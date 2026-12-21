import { describe, expect, it } from 'vitest';
import { validateCitations } from '../src/services/citation.js';
import { classifyAnswerStatus, verifyClaims } from '../src/services/grounding.js';
import type { ScoredChunk } from '../src/types/domain.js';

function chunk(text: string, id = 'chunk-1'): ScoredChunk {
  return {
    chunk: {
      id,
      documentId: 'd1',
      userId: 'u1',
      ordinal: 0,
      text,
      embedding: [],
      page: 1,
      charStart: 0,
      charEnd: text.length,
      edited: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    score: 0.8,
  };
}

describe('validateCitations', () => {
  const context = [chunk('The annual tuition fee is 2500 pounds as set by the board.')];

  it('accepts a citation whose chunk supports the claim', () => {
    const result = validateCitations('[1] The annual tuition fee is 2500 pounds.', context);
    expect(result.emitted).toBe(1);
    expect(result.validated).toBe(1);
    expect(result.precision).toBe(1);
    expect(result.validChunkIds).toEqual(['chunk-1']);
  });

  it('rejects a citation whose chunk does not contain the claimed figure', () => {
    const result = validateCitations('[1] The tuition fee is 9000 pounds.', context);
    expect(result.validated).toBe(0);
    expect(result.invalid[0]!.reason).toMatch(/9000/);
    expect(result.validChunkIds).toEqual([]);
  });

  it('rejects an out-of-range citation number', () => {
    const result = validateCitations('[7] The fee is 2500 pounds.', context);
    expect(result.validated).toBe(0);
    expect(result.invalid[0]!.chunkId).toBe('label-7');
  });

  it('reports coverage separately from precision', () => {
    const result = validateCitations('The fee is 2500 pounds. It is set by the board [1].', context);
    expect(result.precision).toBe(1);
    // One of two factual sentences carries a validated citation.
    expect(result.coverage).toBe(0.5);
  });

  it('accepts a figure the chunk spells out in words', () => {
    const words = [chunk('No Person shall be a Representative who shall not have attained to the Age of twenty five Years.')];
    const result = validateCitations('[1] A Representative must have attained the age of 25 years.', words);
    expect(result.validated).toBe(1);
  });

  it('prefers the primary provision over an index entry for the same claim', () => {
    const index = chunk('Qualifications of Senators. Age thirty years ....... 1 3 3', 'idx');
    index.chunk.contentKind = 'index';
    const provision = chunk('No Person shall be a Senator who shall not have attained to the Age of thirty Years.', 'prov');
    provision.chunk.contentKind = 'primary';
    const result = validateCitations('[1][2] A Senator must be at least thirty years old.', [index, provision]);
    expect(result.validated).toBe(2);
    // Both support the claim, but only the primary provision is returned.
    expect(result.preferredChunkIds).toEqual(['prov']);
  });

  it('ignores citation markers when extracting figures', () => {
    const result = validateCitations('[1] The annual tuition fee is 2500 pounds.', context);
    expect(result.invalid).toEqual([]);
  });
});

describe('verifyClaims (Self-RAG reflection)', () => {
  const context = [chunk('Cotton irrigation consumed approximately 2500 cubic metres of water per hectare.')];

  it('supports a claim backed by the context', () => {
    const v = verifyClaims('Cotton irrigation consumed approximately 2500 cubic metres of water per hectare.', context);
    expect(v.score).toBe(1);
    expect(v.claims[0]!.label).toBe('supported');
  });

  it('flags a claim with a figure that is not in the context', () => {
    const v = verifyClaims('Cotton irrigation consumed approximately 9999 cubic metres of water.', context);
    expect(v.claims[0]!.label).toBe('unsupported');
    expect(v.claims[0]!.reason).toMatch(/9999/);
  });

  it('returns a null score for a refusal - never a perfect faithfulness score', () => {
    const v = verifyClaims("I'd be happy to help! This information isn't available just yet.", context);
    expect(v.score).toBeNull();
    expect(v.total).toBe(0);
  });
});

describe('classifyAnswerStatus', () => {
  it('never counts a fallback as answered', () => {
    expect(classifyAnswerStatus({ answer: 'anything', isFallback: true, validatedCitations: 3, verificationScore: 1 })).toBe('abstained');
  });

  it('marks an uncited answer as a generation failure', () => {
    expect(classifyAnswerStatus({ answer: 'A fact.', isFallback: false, validatedCitations: 0, verificationScore: 1 })).toBe('generation_failed');
  });

  it('marks a weakly supported answer as partially supported', () => {
    expect(classifyAnswerStatus({ answer: 'A fact.', isFallback: false, validatedCitations: 1, verificationScore: 0.4 })).toBe('partially_supported');
  });

  it('marks a grounded answer as answered', () => {
    expect(classifyAnswerStatus({ answer: 'A fact.', isFallback: false, validatedCitations: 1, verificationScore: 0.8 })).toBe('answered');
  });
});
