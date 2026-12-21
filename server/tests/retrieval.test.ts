import { describe, expect, it } from 'vitest';
import {
  assessEvidence,
  buildContext,
  fuseRRF,
  rerankCandidates,
  type RankedChunk,
} from '../src/services/retrieval.js';
import type { ContentKind, ScoredChunk } from '../src/types/domain.js';

let counter = 0;
function scored(text: string, score: number, overrides: Partial<ScoredChunk['chunk']> = {}): ScoredChunk {
  counter += 1;
  return {
    chunk: {
      id: text,
      documentId: 'd1',
      userId: 'u1',
      ordinal: counter,
      text,
      embedding: [],
      page: 1,
      charStart: 0,
      charEnd: text.length,
      edited: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    },
    score,
  };
}

function ranked(text: string, dense: number, kind: ContentKind = 'primary', ordinal = 0): RankedChunk {
  counter += 1;
  return {
    chunk: {
      id: `r${counter}`,
      documentId: 'd1',
      userId: 'u1',
      ordinal,
      text,
      embedding: [],
      page: 1,
      charStart: 0,
      charEnd: text.length,
      edited: false,
      contentKind: kind,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    score: dense,
    denseScore: dense,
    lexicalScore: null,
    fusedScore: dense,
    rerankScore: dense,
    contentKind: kind,
  };
}

describe('reciprocal rank fusion', () => {
  it('rewards chunks that appear in both lists', () => {
    const dense = [scored('alpha', 0.9), scored('bravo', 0.8)];
    const lexical = [scored('charlie', 9), scored('alpha', 5)];
    const fused = fuseRRF(dense, lexical);
    expect(fused[0]!.chunk.text).toBe('alpha');
    // alpha is 1st dense + 2nd lexical; charlie is 1st lexical only.
    expect(fused[0]!.fusedScore).toBeGreaterThan(fused[1]!.fusedScore);
    expect(fused.map((f) => f.chunk.text)).toContain('bravo');
  });

  it('keeps single-list items with their scores', () => {
    const fused = fuseRRF([scored('only-dense', 0.7)], [scored('only-lexical', 3)]);
    const dense = fused.find((f) => f.chunk.text === 'only-dense')!;
    const lexical = fused.find((f) => f.chunk.text === 'only-lexical')!;
    expect(dense.denseScore).toBe(0.7);
    expect(dense.lexicalScore).toBeNull();
    expect(lexical.lexicalScore).toBe(3);
    expect(lexical.denseScore).toBeNull();
  });
});

describe('feature reranking', () => {
  it('prefers the primary provision over an index entry with a slightly higher dense score', () => {
    const question = 'What does the Eighth Amendment prohibit?';
    const fused = fuseRRF(
      [
        scored('Eighth amendment. Excessive bail, fines, punishments ....... 8 ..........', 0.82),
        scored('ARTICLE [VIII.] Excessive bail shall not be required, nor excessive fines imposed, nor cruel and unusual punishments inflicted.', 0.8),
      ],
      [],
    );
    const ranked = rerankCandidates(fused, question);
    expect(ranked[0]!.chunk.text).toMatch(/ARTICLE \[VIII\.\]/);
    expect(ranked[0]!.contentKind).toBe('primary');
    expect(ranked[1]!.contentKind).toBe('index');
  });

  it('boosts a chunk whose heading carries the referenced ordinal', () => {
    const question = 'What did the Seventeenth Amendment change?';
    const fused = fuseRRF(
      [
        scored('The Senate of the United States shall be composed of two Senators from each State.', 0.81),
        scored('ARTICLE [XVII.] The Senate of the United States shall be composed of two Senators from each State, elected by the people thereof, for six years.', 0.79),
      ],
      [],
    );
    const ranked = rerankCandidates(fused, question);
    expect(ranked[0]!.chunk.text).toContain('XVII');
  });
});

describe('evidence assessment (CRAG grading)', () => {
  const thresholds = { correct: 0.35, ambiguous: 0.2 };

  it('NONE for an empty pool - never CORRECT', () => {
    expect(assessEvidence([], 'anything', thresholds).grade).toBe('NONE');
  });

  it('SUFFICIENT when the question terms are covered with a strong dense score', () => {
    const pool = [ranked('cotton irrigation consumed 2500 cubic metres water', 0.8)];
    expect(assessEvidence(pool, 'how much water cotton irrigation', thresholds).grade).toBe('SUFFICIENT');
  });

  it('WEAK for unrelated low-score evidence', () => {
    const pool = [ranked('totally unrelated text about rockets', 0.1)];
    expect(assessEvidence(pool, 'scholarship deadline', thresholds).grade).toBe('WEAK');
  });
});

describe('context construction', () => {
  it('caps support material so index chunks cannot dominate', () => {
    const pool = [
      ranked('primary provision about habeas corpus and suspension', 0.8),
      ranked('primary provision about impeachment judgment and removal', 0.79),
      ...Array.from({ length: 4 }, (_, i) => ranked(`habeas corpus ....... ${i} ..........`, 0.78 - i * 0.01, 'index')),
    ];
    const ctx = buildContext(pool, { maxChunks: 6, maxChars: 100_000, maxNonPrimary: 2 });
    // All primary chunks fit, and the index cap holds at two.
    expect(ctx.selected).toHaveLength(4);
    expect(ctx.selected.filter((c) => c.contentKind === 'primary')).toHaveLength(2);
    expect(ctx.selected.filter((c) => c.contentKind !== 'primary')).toHaveLength(2);
  });

  it('collapses near-duplicate chunks', () => {
    const text = 'The annual tuition fee is 2500 pounds as set by the board of trustees.';
    const pool = [ranked(text, 0.9), ranked(text, 0.88), ranked('A different passage about fees in general.', 0.5)];
    const ctx = buildContext(pool, { maxChunks: 5, maxChars: 100_000 });
    expect(ctx.selected).toHaveLength(2);
    expect(ctx.droppedDuplicates).toBeGreaterThan(0);
  });

  it('expands a provision that was cut mid-sentence with its neighbour', () => {
    const pool = [
      ranked('ARTICLE V. The Congress, whenever two thirds of both Houses shall deem it necessary, shall propose Amendments to this Constitution, or, on the Application of the Legislatures of two thirds of the several States, shall call a Convention for proposing Amendments, which', 0.8, 'primary', 10),
      ranked('in either Case, shall be valid to all Intents and Purposes, as Part of this Constitution, when ratified by the Legislatures of three fourths of the several States, or by Conventions in three fourths thereof.', 0.7, 'primary', 11),
    ];
    const ctx = buildContext(pool, { maxChunks: 4, maxChars: 100_000 });
    expect(ctx.selected).toHaveLength(2);
    expect(ctx.expandedNeighbours).toBe(1);
    expect(ctx.selected[1]!.chunk.text).toMatch(/three fourths/);
  });

  it('expands backwards when the selected chunk starts mid-sentence', () => {
    const pool = [
      ranked('in either Case, shall be valid to all Intents and Purposes, as Part of this Constitution, when ratified by the Legislatures of three fourths of the several States.', 0.8, 'primary', 11),
      ranked('ARTICLE V. The Congress, whenever two thirds of both Houses shall deem it necessary, shall propose Amendments to this Constitution, which,', 0.7, 'primary', 10),
    ];
    const ctx = buildContext(pool, { maxChunks: 4, maxChars: 100_000 });
    expect(ctx.selected.map((c) => c.chunk.ordinal)).toContain(10);
    expect(ctx.expandedNeighbours).toBe(1);
  });
});
