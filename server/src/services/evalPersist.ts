/**
 * Evaluation persistence.
 *
 * Every chat answer produces one evaluation record. The record carries the
 * pipeline's own metadata (candidates, selected context, citation validation,
 * CRAG/Self-RAG decisions) plus metrics computed here:
 *
 *   faithfulness      LLM judge when available, else the pipeline's claim verifier
 *   answer relevancy  embedding cosine(question, answer) - semantic, paraphrase-safe
 *   context precision rank-weighted average precision over passage usefulness
 *   context recall    ground truth only (offline benchmark, expected answer)
 *   answer correctness ground truth only (offline benchmark, expected answer)
 *   retrieval metrics precision@k / recall@k / MRR / nDCG  (offline, relevant chunk ids)
 *
 * Online records never invent ground truth: context recall, answer correctness
 * and retrieval metrics stay null unless the caller supplies the references.
 */
import { env } from '../config/env.js';
import type { Store } from '../db/store.js';
import type { EvaluationRecord, ScoredChunk } from '../types/domain.js';
import type { LlmProvider } from './llm/index.js';
import { getLlmProvider } from './llm/index.js';
import { getRagConfig } from './ragConfig.js';
import { judgeAnswer } from './judge.js';
import {
  answerCorrectnessHeuristic,
  averagePrecision,
  embeddingRelevancy,
  keyFactCoverage,
  mrr,
  ndcgAtK,
  precisionAtK,
  recallAtK,
  tokenOverlap,
} from './evaluation.js';

/** Version of the evaluation methodology persisted on every record. */
export const EVALUATION_VERSION = '2.0.0';

export interface RecordEvaluationOptions {
  mode?: 'online' | 'offline';
  documentIds?: string[];
  expectedAnswer?: string | null;
  relevantChunkIds?: string[];
  benchmarkId?: string | null;
  /** Judge provider; defaults to the configured LLM. */
  provider?: LlmProvider;
}

export async function recordEvaluation(
  store: Store,
  userId: string,
  question: string,
  result: {
    answer: string;
    citations: { chunkId: string; documentId: string; score: number }[];
    retrievedCount: number;
    meta?: any;
  },
  options: RecordEvaluationOptions = {},
): Promise<EvaluationRecord | null> {
  const cfg = getRagConfig();
  const mode = options.mode ?? 'online';
  if (!cfg.onlineEvalEnabled && mode === 'online') return null;

  const meta = result.meta ?? {};
  const contextChunks: ScoredChunk[] = meta.retrievedChunks ?? [];
  const answer = result.answer ?? '';
  const expectedAnswer = options.expectedAnswer?.trim() ? options.expectedAnswer.trim() : null;
  const k = contextChunks.length || undefined;

  try {
    // ---- semantic judge (one structured call; optional) -------------------
    const judgeEnabled = cfg.llmJudgeEnabled;
    const judge = judgeEnabled
      ? await judgeAnswer({
          provider: options.provider ?? getLlmProvider(),
          question,
          answer,
          passages: contextChunks.map((c, i) => ({ n: i + 1, text: c.chunk.text })),
          ...(expectedAnswer ? { expectedAnswer } : {}),
        })
      : null;

    // ---- faithfulness ------------------------------------------------------
    let faithfulnessScore: number | null = meta.faithfulnessScore ?? null;
    let hallucinationFindings: string[] = meta.hallucinationFindings ?? [];
    if (judge && judge.claims.length) {
      const supported = judge.claims.filter((c) => c.label === 'supported').length;
      const partial = judge.claims.filter((c) => c.label === 'partial').length;
      faithfulnessScore = (supported + 0.5 * partial) / judge.claims.length;
      hallucinationFindings = judge.claims
        .filter((c) => c.label === 'unsupported' || c.label === 'contradicted')
        .map((c) => c.claim);
    }

    // ---- answer relevancy (semantic) ---------------------------------------
    const answerRelevancyScore = await embeddingRelevancy(question, answer);

    // ---- context precision --------------------------------------------------
    let contextPrecision: number | null = null;
    if (contextChunks.length) {
      const validIds = new Set((result.citations ?? []).map((c) => c.chunkId));
      const relevance: boolean[] = judge?.passageRelevance.length
        ? judge.passageRelevance
        : contextChunks.map((c) => validIds.has(c.chunk.id) || tokenOverlap(question, c.chunk.text) >= 0.5);
      contextPrecision = averagePrecision(relevance);
    }

    // ---- ground-truth metrics (offline only) --------------------------------
    const contextText = contextChunks.map((c) => c.chunk.text).join('\n');
    const contextRecall = expectedAnswer ? keyFactCoverage(expectedAnswer, contextText) : null;
    const answerCorrectness = expectedAnswer
      ? (judge?.correctness ?? answerCorrectnessHeuristic(expectedAnswer, answer))
      : null;

    const relevant = options.relevantChunkIds ?? [];
    const hasGroundTruthChunks = relevant.length > 0 && contextChunks.length > 0;
    const retrievalRecallAtK = hasGroundTruthChunks ? recallAtK(contextChunks, relevant, k ?? contextChunks.length) : null;
    const retrievalPrecisionAtK = hasGroundTruthChunks ? precisionAtK(contextChunks, relevant, k ?? contextChunks.length) : null;
    const mrrAtK = hasGroundTruthChunks ? mrr(contextChunks, relevant) : null;
    const ndcg = hasGroundTruthChunks ? ndcgAtK(contextChunks, relevant, k) : null;

    // ---- token usage and cost ----------------------------------------------
    const usage = meta.tokenUsage as { promptTokens: number; completionTokens: number; totalTokens: number } | null;
    const tokenUsage = usage ? usage.totalTokens : Math.round(answer.length / 4);
    const tokenUsageSource = usage ? 'provider' : 'estimated';
    const priceIn = env.RAG_COST_INPUT_PER_1M;
    const priceOut = env.RAG_COST_OUTPUT_PER_1M;
    const estimatedCost =
      usage && priceIn !== undefined && priceOut !== undefined
        ? (usage.promptTokens / 1_000_000) * priceIn + (usage.completionTokens / 1_000_000) * priceOut
        : null;

    const answerStatus = meta.answerStatus ?? null;
    const retrievalSufficient =
      answerStatus === 'answered' || answerStatus === 'partially_supported'
        ? meta.retrievalSufficient === true
        : false;

    const method = [
      judge ? 'llm-judge' : 'heuristic-claims',
      'embedding-relevancy',
      'rank-weighted-context-precision',
      expectedAnswer ? 'ground-truth-correctness' : null,
    ]
      .filter(Boolean)
      .join('+');

    return await store.createEvaluation({
      userId,
      question,
      answer,
      retrievedChunkIds: (result.citations ?? []).map((c) => c.chunkId),
      retrievedDocumentIds: [...new Set((result.citations ?? []).map((c) => c.documentId))],
      retrievalScores: (result.citations ?? []).map((c) => c.score),
      retrievalQuality: meta.retrievalQuality ?? null,
      faithfulnessScore,
      answerRelevancyScore,
      contextPrecision,
      contextRecall,
      answerCorrectness,
      hallucinationFindings,
      retryCount: meta.retryCount ?? 0,
      selfRagDecisions: meta.selfRagDecisions ?? [],
      cragActions: meta.cragActions ?? [],
      processingTimeMs: meta.processingTimeMs ?? null,
      tokenUsage,
      estimatedCost,
      mode,
      benchmarkId: options.benchmarkId ?? null,
      documentIds: options.documentIds ?? [],
      expectedAnswer,
      retrievalCandidates: meta.candidates ?? [],
      selectedContextChunkIds: meta.selectedContextChunkIds ?? [],
      citationValidation: meta.citationValidation ?? null,
      answerStatus,
      abstentionReason: meta.abstentionReason ?? null,
      retrievalSufficient,
      retrievalRecallAtK,
      retrievalPrecisionAtK,
      mrr: mrrAtK,
      ndcgAtK: ndcg,
      evaluationMethod: method,
      evaluationVersion: EVALUATION_VERSION,
      judgeModel: judge?.model ?? null,
      promptVersion: meta.promptVersion ?? null,
      tokenUsageSource,
      providerPromptTokens: usage?.promptTokens ?? null,
      providerCompletionTokens: usage?.completionTokens ?? null,
    });
  } catch (err) {
    console.warn(`  ! could not record evaluation: ${(err as Error).message}`);
    return null;
  }
}
