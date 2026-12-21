/**
 * Grounding checks: claim-level verification of an answer against the context
 * that was actually retrieved, plus the outcome classification that keeps a
 * refusal from ever being counted as a successful answer.
 *
 * The deterministic verifier is always available (offline, no extra LLM call).
 * A semantic LLM judge can be layered on top by the evaluation service; its
 * verdicts use the same ClaimLabel vocabulary.
 */
import type { AnswerStatus, ScoredChunk } from '../types/domain.js';
import { FALLBACK_REPLY } from './fallback.js';
import { containsNumber, extractNumbers, keyTerms, splitSentences, tokenize } from './textStructure.js';

export type ClaimLabel = 'supported' | 'partial' | 'unsupported' | 'contradicted';

export interface ClaimVerdict {
  claim: string;
  label: ClaimLabel;
  reason: string;
}

export interface ClaimVerification {
  /** (supported + 0.5*partial) / total, null when there is nothing to verify. */
  score: number | null;
  total: number;
  supported: number;
  partial: number;
  unsupported: number;
  contradicted: number;
  claims: ClaimVerdict[];
  method: 'heuristic' | 'llm-judge';
}

function isNonFactual(sentence: string): boolean {
  return (
    /i'd be happy to help/i.test(sentence) ||
    /this information isn'?t available/i.test(sentence) ||
    /how can i (?:assist|help)/i.test(sentence) ||
    /you're welcome/i.test(sentence) ||
    /doing well/i.test(sentence) ||
    /answer assembled locally/i.test(sentence) ||
    // Meta-statements about the retrieved excerpts are not claims about the
    // document: the pipeline tracks their coverage separately via answer status.
    /retrieved passages do not cover/i.test(sentence) ||
    /not (?:included|referenced) in the (?:provided|supplied) (?:passages|excerpts)/i.test(sentence) ||
    /cannot be confirmed from the given material/i.test(sentence) ||
    /^(?:hello|hi|hi there|hey|goodbye|good morning|good afternoon|good evening)\b/i.test(sentence.trim())
  );
}

function numbers(text: string): string[] {
  return extractNumbers(text);
}

/**
 * Deterministic claim verification.
 *
 * Each factual sentence is a claim. A claim with a figure that does not occur
 * in the evidence can never be supported. Otherwise it is supported when at
 * least 60% of its content terms occur in the context, partial at 30%.
 */
export function verifyClaims(answer: string, chunks: ScoredChunk[]): ClaimVerification {
  const contextTokens = new Set(chunks.flatMap((c) => tokenize(c.chunk.text)));
  const contextText = chunks.map((c) => c.chunk.text).join('\n');
  const claims: ClaimVerdict[] = [];

  // A fixed refusal is not a factual claim: drop it before splitting so its
  // continuation sentences are not scored as unsupported assertions.
  const factualText = answer.split(FALLBACK_REPLY).join(' ');

  for (const sentence of splitSentences(factualText)) {
    if (isNonFactual(sentence)) continue;
    const tokens = tokenize(sentence);
    if (!tokens.length) continue;
    const sentenceNumbers = numbers(sentence);
    const missingNumber = sentenceNumbers.find((n) => !containsNumber(contextText, n));
    const hits = tokens.filter((t) => contextTokens.has(t)).length;
    const ratio = hits / tokens.length;

    let label: ClaimLabel;
    let reason: string;
    if (missingNumber) {
      label = 'unsupported';
      reason = `figure "${missingNumber}" is not present in the retrieved evidence`;
    } else if (ratio >= 0.6) {
      label = 'supported';
      reason = `${(ratio * 100).toFixed(0)}% of claim terms found in evidence`;
    } else if (ratio >= 0.3) {
      label = 'partial';
      reason = `only ${(ratio * 100).toFixed(0)}% of claim terms found in evidence`;
    } else {
      label = 'unsupported';
      reason = `only ${(ratio * 100).toFixed(0)}% of claim terms found in evidence`;
    }
    claims.push({ claim: sentence, label, reason });
  }

  const count = (l: ClaimLabel) => claims.filter((c) => c.label === l).length;
  const supported = count('supported');
  const partial = count('partial');
  const unsupported = count('unsupported');
  const contradicted = count('contradicted');
  const total = claims.length;
  return {
    score: total ? (supported + 0.5 * partial) / total : null,
    total,
    supported,
    partial,
    unsupported,
    contradicted,
    claims,
    method: 'heuristic',
  };
}

/** Share of the question's key terms that the answer actually addresses. */
export function questionCoverage(question: string, answer: string): number {
  const terms = keyTerms(question);
  if (!terms.length) return 1;
  const answerTokens = new Set(tokenize(answer));
  return terms.filter((t) => answerTokens.has(t)).length / terms.length;
}

export interface AnswerStatusInput {
  answer: string;
  isFallback: boolean;
  validatedCitations: number;
  verificationScore: number | null;
}

/**
 * Classify the outcome. A fallback is an abstention - never an "answered"
 * query - and an answer with no validated citation is ungrounded.
 */
export function classifyAnswerStatus(input: AnswerStatusInput): AnswerStatus {
  if (input.isFallback) return 'abstained';
  if (!input.answer.trim()) return 'generation_failed';
  if (input.validatedCitations === 0) return 'generation_failed';
  if (input.verificationScore !== null && input.verificationScore < 0.5) return 'partially_supported';
  return 'answered';
}
