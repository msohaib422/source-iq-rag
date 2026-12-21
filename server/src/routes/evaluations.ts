import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, requireAuth, validate } from '../middleware/index.js';
import { resolveKnowledgeBaseId } from '../services/accounts.js';
import { getRagConfig, setRagConfig } from '../services/ragConfig.js';
import { runRagPipeline } from '../services/rag.js';
import { recordEvaluation } from '../services/evalPersist.js';
import { getLlmProvider } from '../services/llm/index.js';
import type { EvaluationRecord } from '../types/domain.js';

export const evaluationsRouter = Router();
evaluationsRouter.use(requireAuth);

evaluationsRouter.get('/config', asyncHandler(async (_req, res) => {
  res.json({ config: getRagConfig() });
}));

evaluationsRouter.patch('/config', validate(z.object({
  selfRagEnabled: z.boolean().optional(),
  cragEnabled: z.boolean().optional(),
  onlineEvalEnabled: z.boolean().optional(),
  hybridEnabled: z.boolean().optional(),
  rerankEnabled: z.boolean().optional(),
  llmJudgeEnabled: z.boolean().optional(),
  maxRetries: z.number().int().min(0).max(5).optional(),
  correctThreshold: z.number().min(0).max(1).optional(),
  ambiguousThreshold: z.number().min(0).max(1).optional(),
})), asyncHandler(async (req, res) => {
  const config = setRagConfig(req.body);
  res.json({ config });
}));

evaluationsRouter.get('/stats', asyncHandler(async (req, res) => {
  const kbId = await resolveKnowledgeBaseId(req.ctx.store, req.user!);
  const stats = await req.ctx.store.evaluationStats(kbId);
  res.json({ stats });
}));

evaluationsRouter.get('/', validate(z.object({
  limit: z.coerce.number().int().positive().max(200).default(50),
  skip: z.coerce.number().int().min(0).default(0),
  mode: z.enum(['online', 'offline']).optional(),
}), 'query'), asyncHandler(async (req, res) => {
  const kbId = await resolveKnowledgeBaseId(req.ctx.store, req.user!);
  const { limit, skip, mode } = req.query as any;
  const result = await req.ctx.store.listEvaluations(kbId, { limit, skip, mode });
  res.json(result);
}));

evaluationsRouter.get('/:id', asyncHandler(async (req, res) => {
  const kbId = await resolveKnowledgeBaseId(req.ctx.store, req.user!);
  const ev = await req.ctx.store.getEvaluation(req.params.id as string, kbId);
  if (!ev) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Evaluation not found.' } });
    return;
  }
  res.json({ evaluation: ev });
}));

// Benchmark run: offline evaluation against ground truth. Each item runs the
// real pipeline and persists a record with retrieval metrics, context recall,
// answer correctness and abstention status. Document scoping is preserved.
const benchmarkSchema = z.object({
  benchmarkId: z.string().trim().max(100).optional(),
  documentIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  topK: z.number().int().positive().max(20).optional(),
  items: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(2000),
        expectedAnswer: z.string().trim().max(4000).optional(),
        relevantChunkIds: z.array(z.string().trim()).max(500).optional(),
        /** false = the document cannot answer it; abstention is then correct. */
        answerable: z.boolean().optional(),
        documentIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
      }),
    )
    .min(1)
    .max(50),
});

evaluationsRouter.post('/benchmark', asyncHandler(async (req, res) => {
  const kbId = await resolveKnowledgeBaseId(req.ctx.store, req.user!);
  const body = benchmarkSchema.parse(req.body ?? {});
  const provider = getLlmProvider();
  const benchmarkId = body.benchmarkId ?? `bench-${Date.now()}`;

  // Prime titles so offline citations resolve exactly like online ones.
  const all = await req.ctx.store.listDocuments(kbId);
  await req.ctx.primeDocumentTitles(kbId, all.map((d) => d.id));

  const records: EvaluationRecord[] = [];
  const failures: { question: string; error: string }[] = [];
  for (const item of body.items) {
    const documentIds = item.documentIds ?? body.documentIds;
    try {
      const { result, meta } = await runRagPipeline(
        req.ctx.store,
        {
          userId: kbId,
          question: item.question,
          ...(documentIds?.length ? { documentIds } : {}),
          ...(body.topK ? { limit: body.topK } : {}),
        },
        provider,
      );
      const record = await recordEvaluation(req.ctx.store, kbId, item.question, { ...result, meta }, {
        mode: 'offline',
        documentIds: documentIds ?? [],
        expectedAnswer: item.expectedAnswer ?? null,
        relevantChunkIds: item.relevantChunkIds ?? [],
        benchmarkId,
        provider,
      });
      if (record) records.push(record);
    } catch (err) {
      // One provider failure must not abort the remaining benchmark items.
      failures.push({ question: item.question, error: (err as Error).message });
      console.warn(`  ! benchmark item failed: ${(err as Error).message}`);
    }
  }

  const avg = (xs: (number | null | undefined)[]) => {
    const nums = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
    return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
  };
  const itemFor = (q: string) => body.items.find((i) => i.question === q);
  const abstained = records.filter((r) => r.answerStatus === 'abstained' || r.answerStatus === 'retrieval_failed');
  const unanswerable = body.items.filter((i) => i.answerable === false);
  const abstentionPrecision = abstained.length
    ? abstained.filter((r) => itemFor(r.question)?.answerable === false).length / abstained.length
    : null;
  const abstentionRecall = unanswerable.length
    ? abstained.filter((r) => unanswerable.some((i) => i.question === r.question)).length / unanswerable.length
    : null;

  res.json({
    benchmarkId,
    count: records.length,
    aggregate: {
      avgAnswerCorrectness: avg(records.map((r) => r.answerCorrectness)),
      avgContextRecall: avg(records.map((r) => r.contextRecall)),
      avgFaithfulness: avg(records.map((r) => r.faithfulnessScore)),
      avgAnswerRelevancy: avg(records.map((r) => r.answerRelevancyScore)),
      avgContextPrecision: avg(records.map((r) => r.contextPrecision)),
      avgCitationPrecision: avg(records.map((r) => r.citationValidation?.precision ?? null)),
      avgRetrievalRecallAtK: avg(records.map((r) => r.retrievalRecallAtK)),
      avgRetrievalPrecisionAtK: avg(records.map((r) => r.retrievalPrecisionAtK)),
      avgMrr: avg(records.map((r) => r.mrr)),
      avgNdcgAtK: avg(records.map((r) => r.ndcgAtK)),
      abstentionPrecision,
      abstentionRecall,
      answered: records.filter((r) => r.answerStatus === 'answered').length,
      partiallySupported: records.filter((r) => r.answerStatus === 'partially_supported').length,
      abstained: records.filter((r) => r.answerStatus === 'abstained').length,
      retrievalFailed: records.filter((r) => r.answerStatus === 'retrieval_failed').length,
      generationFailed: records.filter((r) => r.answerStatus === 'generation_failed').length,
      avgLatencyMs: avg(records.map((r) => r.processingTimeMs)),
      failures: failures.length,
    },
    failures,
    results: records.map((r) => ({
      id: r.id,
      question: r.question,
      answer: r.answer,
      answerStatus: r.answerStatus,
      answerCorrectness: r.answerCorrectness,
      contextRecall: r.contextRecall,
      faithfulness: r.faithfulnessScore,
      relevancy: r.answerRelevancyScore,
      contextPrecision: r.contextPrecision,
      citationPrecision: r.citationValidation?.precision ?? null,
      retrievalRecallAtK: r.retrievalRecallAtK,
      retrievalPrecisionAtK: r.retrievalPrecisionAtK,
      mrr: r.mrr,
      ndcgAtK: r.ndcgAtK,
      latencyMs: r.processingTimeMs,
      citations: r.retrievedChunkIds,
    })),
  });
}));

evaluationsRouter.get('/benchmark/results', asyncHandler(async (req, res) => {
  const kbId = await resolveKnowledgeBaseId(req.ctx.store, req.user!);
  const result = await req.ctx.store.listEvaluations(kbId, { limit: 200, mode: 'offline' });
  res.json(result);
}));