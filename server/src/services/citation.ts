/**
 * Citation validation.
 *
 * A citation is evidence, not decoration: a bracketed marker the model emitted
 * only counts when the chunk it points at actually supports the sentence it is
 * attached to. This module verifies each (sentence, chunk) pair, drops chunks
 * that support nothing, and reports precision and coverage separately.
 */
import type { CitationValidation, ScoredChunk } from '../types/domain.js';
import { classifyContent, containsNumber, extractNumbers, splitSentences, tokenize } from './textStructure.js';

const CITATION_MARKER = /[\[［【]\s*(\d{1,2})(?:\s*†[^\]］】]*)?\s*[\]］】]/g;

/** Sentences that are pleasantries or refusals carry no factual claim. */
function isNonFactual(sentence: string): boolean {
  return (
    /i'd be happy to help/i.test(sentence) ||
    /how can i (?:assist|help)/i.test(sentence) ||
    /you're welcome/i.test(sentence) ||
    /answer assembled locally/i.test(sentence) ||
    /^(?:hello|hi|hi there|hey|goodbye|good morning|good afternoon|good evening)\b/i.test(sentence.trim()) ||
    /doing well/i.test(sentence)
  );
}

function numbers(text: string): string[] {
  return extractNumbers(text);
}

export interface SentenceCitationCheck {
  sentence: string;
  citedChunkIds: string[];
  supportedChunkIds: string[];
  reason: string;
}

export interface CitationCheckResult extends CitationValidation {
  perSentence: SentenceCitationCheck[];
  validChunkIds: string[];
  /**
   * Chunks that should actually be returned: for each claim, primary
   * provisions win over index/support material that supports the same claim.
   */
  preferredChunkIds: string[];
}

/**
 * Verify every citation marker against its chunk.
 *
 * Support rule for a (sentence, chunk) pair:
 *  - every number in the sentence must appear in the chunk (a wrong figure is
 *    never supported), and
 *  - at least 45% of the sentence's content tokens must appear in the chunk.
 * A chunk is kept only if it supports at least one sentence citing it.
 */
export function validateCitations(
  rawAnswer: string,
  contextChunks: ScoredChunk[],
): CitationCheckResult {
  const sentences = splitSentences(rawAnswer);
  const perSentence: SentenceCitationCheck[] = [];
  const invalidMap = new Map<string, string>();
  const valid = new Set<string>();
  const preferred = new Set<string>();
  let emitted = 0;
  let validated = 0;
  let factualSentences = 0;
  let coveredSentences = 0;

  const chunkTokens = contextChunks.map((c) => new Set(tokenize(c.chunk.text)));

  for (const sentence of sentences) {
    if (isNonFactual(sentence)) continue;
    const labels = [...sentence.matchAll(CITATION_MARKER)].map((m) => Number(m[1]));
    if (!isNonFactual(sentence)) factualSentences += 1;
    if (!labels.length) {
      perSentence.push({ sentence, citedChunkIds: [], supportedChunkIds: [], reason: 'no-citation' });
      continue;
    }
    const citedChunkIds: string[] = [];
    const supportedChunkIds: string[] = [];
    const sentenceTokens = tokenize(sentence);
    const sentenceNumbers = numbers(sentence);

    for (const label of [...new Set(labels)]) {
      emitted += 1;
      const index = label - 1;
      const scored = contextChunks[index];
      if (!scored) {
        invalidMap.set(`label-${label}`, 'citation number is out of range');
        continue;
      }
      const chunkId = scored.chunk.id;
      citedChunkIds.push(chunkId);

      const tokens = chunkTokens[index]!;
      const hits = sentenceTokens.filter((t) => tokens.has(t)).length;
      const ratio = sentenceTokens.length ? hits / sentenceTokens.length : 0;
      const missingNumber = sentenceNumbers.find((n) => !containsNumber(scored.chunk.text, n));

      if (missingNumber) {
        invalidMap.set(chunkId, `figure "${missingNumber}" does not appear in the cited chunk`);
      } else if (ratio < 0.45 && sentenceTokens.length >= 3) {
        invalidMap.set(chunkId, `cited chunk shares only ${(ratio * 100).toFixed(0)}% of the claim's terms`);
      } else {
        validated += 1;
        supportedChunkIds.push(chunkId);
        valid.add(chunkId);
      }
    }
    if (supportedChunkIds.length) coveredSentences += 1;
    // Evidence role: a primary provision beats an index entry for the same claim.
    const supportedScored = supportedChunkIds
      .map((id) => contextChunks.find((c) => c.chunk.id === id))
      .filter((c): c is ScoredChunk => Boolean(c));
    const primarySupported = supportedScored.filter(
      (c) => (c.chunk.contentKind ?? classifyContent(c.chunk.text)) === 'primary',
    );
    for (const c of primarySupported.length ? primarySupported : supportedScored) preferred.add(c.chunk.id);
    perSentence.push({
      sentence,
      citedChunkIds,
      supportedChunkIds,
      reason: supportedChunkIds.length ? 'supported' : 'unsupported',
    });
  }

  return {
    emitted,
    validated,
    invalid: [...invalidMap.entries()].map(([chunkId, reason]) => ({ chunkId, reason })),
    precision: emitted ? validated / emitted : null,
    coverage: factualSentences ? coveredSentences / factualSentences : null,
    perSentence,
    validChunkIds: [...valid],
    preferredChunkIds: [...preferred],
  };
}
