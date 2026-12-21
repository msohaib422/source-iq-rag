import { describe, expect, it } from 'vitest';
import { chunkText, normalizePages } from '../src/services/chunker.js';

describe('structure-aware chunking', () => {
  it('keeps a whole provision in one chunk when it fits', () => {
    const articleV =
      'ARTICLE V. The Congress, whenever two thirds of both Houses shall deem it necessary, shall propose Amendments to this Constitution, or, on the Application of the Legislatures of two thirds of the several States, shall call a Convention for proposing Amendments, which, in either Case, shall be valid to all Intents and Purposes, as Part of this Constitution, when ratified by the Legislatures of three fourths of the several States, or by Conventions in three fourths thereof, as the one or the other Mode of Ratification may be proposed by the Congress.';
    const chunks = chunkText(`ARTICLE IV. Something else entirely.\n\n${articleV}\n\nARTICLE VI. More text.`, {
      size: 900,
      overlap: 150,
    });
    const withArticleV = chunks.filter((c) => c.text.includes('ARTICLE V.'));
    expect(withArticleV).toHaveLength(1);
    expect(withArticleV[0]!.text).toContain('Conventions in three fourths thereof');
  });

  it('does not start a chunk with an orphaned heading', () => {
    const text = `${'Filler sentence about a topic. '.repeat(20)}\n\nARTICLE V.\n\nThe Congress shall propose amendments when two thirds of both Houses agree.`;
    const chunks = chunkText(text, { size: 400, overlap: 40 });
    for (const chunk of chunks) {
      expect(chunk.text.trim()).not.toMatch(/^ARTICLE V\.$/);
    }
  });

  it('preserves size bounds with paragraph-aware packing', () => {
    const text = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} has a few words in it.`).join('\n\n');
    const chunks = chunkText(text, { size: 300, overlap: 50 });
    for (const chunk of chunks) expect(chunk.text.length).toBeLessThanOrEqual(300);
    for (let i = 1; i < chunks.length; i += 1) {
      expect(chunks[i]!.charStart).toBeGreaterThan(chunks[i - 1]!.charStart);
    }
  });

  it('joins a provision that continues across a page break', () => {
    const pages = [
      'ARTICLE V. The Congress shall propose Amendments, which,',
      'in either Case, shall be valid when ratified by three fourths.',
    ];
    const { text } = normalizePages(pages);
    expect(text).toContain('which, in either Case');
    expect(text).not.toContain('which,\n\nin either');
  });

  it('accepts pre-normalised text without normalising twice', () => {
    const text = 'Already  normalised text.';
    const chunks = chunkText(text, { size: 900, overlap: 100, normalized: true });
    expect(chunks[0]!.text).toBe(text);
  });
});
