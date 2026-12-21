/**
 * Structure-aware chunking for PDF-extracted prose.
 *
 * PDF text extraction yields hard-wrapped lines, so whitespace is normalised
 * first (keeping paragraph breaks). The text is then packed paragraph-first:
 * a whole paragraph - a constitutional clause, a section - is kept in one
 * chunk whenever it fits, so provisions are not split mid-sentence. Only an
 * oversized paragraph is broken down, first at sentence boundaries and only
 * then at the recursive separators used before.
 *
 * A configurable overlap keeps boundary content retrievable; the overlap is
 * aligned to a word boundary and never pushes a chunk over the size budget.
 */
export interface ChunkingOptions {
  size: number;
  overlap: number;
  /** The input is already whitespace-normalised (e.g. per-page text joined by ingest). */
  normalized?: boolean;
}

export interface TextChunk {
  text: string;
  charStart: number;
  charEnd: number;
}

/**
 * Collapse PDF whitespace noise while preserving paragraph structure.
 *
 * pdf.js returns hard-wrapped lines, so a single `\n` inside a paragraph means
 * "the line broke here", not "new paragraph". We therefore:
 *   1. normalise line endings and strip NUL / soft-hyphen noise,
 *   2. collapse runs of spaces and tabs,
 *   3. trim whitespace around every newline,
 *   4. collapse runs of 2+ newlines into a paragraph marker,
 *   5. turn any remaining *single* newline into a space (unwrapping),
 *   6. restore the paragraph breaks.
 */
export function normalizeWhitespace(input: string): string {
  const PARAGRAPH = '\u241F';
  return (
    input
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000\u00ad]/g, '')
      .replace(/[ \t\u00a0]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim()
      .replace(/\n{2,}/g, PARAGRAPH)
      .replace(/\n/g, ' ')
      .split(PARAGRAPH)
      .join('\n\n')
      .trim()
  );
}

const SEPARATORS = ['\n\n', '\n', '. ', '! ', '? ', '; ', ', ', ' ', ''] as const;

function findSplitIndex(text: string, start: number, end: number, size: number): { index: number; separator: string } {
  // Look for the last separator that still fits inside `size`.
  for (const sep of SEPARATORS) {
    if (sep === '') continue;
    let idx = text.lastIndexOf(sep, start + size);
    if (idx > start && idx + sep.length <= end) {
      return { index: idx, separator: sep };
    }
    // `lastIndexOf(needle, from)` searches backwards from `from`, so also try
    // searching from the nominal end for long separators.
    if (sep.length > 1) {
      const window = text.slice(start, end);
      const rel = window.lastIndexOf(sep, size);
      if (rel > 0) return { index: start + rel, separator: sep };
    }
  }
  return { index: -1, separator: '' };
}

interface Unit {
  text: string;
  start: number;
  end: number;
}

/** A heading-like paragraph ("ARTICLE V.", "SECTION 2.") sticks to what follows. */
function isHeading(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 90 || t.length < 2) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (!letters) return false;
  const upperRatio = letters.replace(/[^A-Z]/g, '').length / letters.length;
  return upperRatio >= 0.8 || /^(article|section|amendment)\b/i.test(t);
}

/** Split a paragraph into sentence units with absolute offsets. */
function sentenceUnits(paragraph: string, base: number): Unit[] {
  const units: Unit[] = [];
  const re = /[^.!?]*[.!?]+["')\]]*\s*|[^.!?]+$/g;
  for (const match of paragraph.matchAll(re)) {
    const raw = match[0];
    if (!raw || !raw.trim()) continue;
    const start = base + (match.index ?? 0);
    units.push({ text: raw.trim(), start, end: start + raw.trimEnd().length });
  }
  return units.length ? units : [{ text: paragraph, start: base, end: base + paragraph.length }];
}

/** Break one oversized unit into size-bounded pieces using the recursive separators. */
function splitOversized(unit: Unit, size: number): Unit[] {
  const out: Unit[] = [];
  let pos = 0;
  while (pos < unit.text.length) {
    const remaining = unit.text.length - pos;
    if (remaining <= size) {
      const tail = unit.text.slice(pos);
      out.push({ text: tail, start: unit.start + pos, end: unit.start + pos + tail.length });
      break;
    }
    const end = pos + size;
    const { index, separator } = findSplitIndex(unit.text, pos, end, size);
    const cut = index > pos ? index + separator.length : end;
    const piece = unit.text.slice(pos, cut);
    out.push({ text: piece, start: unit.start + pos, end: unit.start + pos + piece.length });
    pos = cut;
  }
  return out;
}

/** All atomic units of a normalised text, in reading order. */
function toUnits(normalized: string, size: number): Unit[] {
  const units: Unit[] = [];
  let cursor = 0;
  const paragraphs = normalized.split('\n\n');
  for (const paragraph of paragraphs) {
    const base = cursor;
    cursor += paragraph.length + 2; // account for the separator
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    if (trimmed.length <= size) {
      units.push({ text: trimmed, start: base, end: base + paragraph.trimEnd().length });
      continue;
    }
    for (const sentence of sentenceUnits(trimmed, base)) {
      if (sentence.text.length <= size) units.push(sentence);
      else units.push(...splitOversized(sentence, size));
    }
  }
  // Glue a heading to the unit that follows it so "ARTICLE V." never starts a
  // chunk that ends before its provision.
  const merged: Unit[] = [];
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i]!;
    const next = units[i + 1];
    if (next && isHeading(unit.text) && unit.text.length + 1 + next.text.length <= size) {
      merged.push({ text: `${unit.text} ${next.text}`, start: unit.start, end: next.end });
      i += 1;
    } else {
      merged.push(unit);
    }
  }
  return merged;
}

/** Overlap tail of a chunk, aligned to a word boundary and capped by `overlap`. */
function overlapTail(text: string, overlap: number): string {
  if (overlap <= 0 || text.length <= overlap) return overlap > 0 ? text : '';
  const tail = text.slice(text.length - overlap);
  const space = tail.indexOf(' ');
  return (space >= 0 ? tail.slice(space + 1) : tail).trimStart();
}

/**
 * Split normalised text into overlapping chunks. Returns chunks in reading
 * order with absolute character offsets into the *normalised* text.
 */
export function chunkText(text: string, options: ChunkingOptions): TextChunk[] {
  const normalized = options.normalized ? text : normalizeWhitespace(text);
  const { size, overlap } = options;

  if (normalized.length === 0) return [];
  if (normalized.length <= size) {
    return [{ text: normalized, charStart: 0, charEnd: normalized.length }];
  }

  const units = toUnits(normalized, size);
  const chunks: TextChunk[] = [];

  let current: Unit[] = [];
  let currentLength = 0;
  let prefix: { text: string; start: number } | null = null;

  const flush = () => {
    if (!current.length) return;
    const text = current.map((u) => u.text).join(' ');
    const start = prefix ? prefix.start : current[0]!.start;
    chunks.push({ text, charStart: start, charEnd: current[current.length - 1]!.end });
    prefix = null;
    current = [];
    currentLength = 0;
  };

  for (const unit of units) {
    // Effective capacity left in this chunk, accounting for an overlap prefix.
    const prefixLength = current.length === 0 && prefix ? prefix.text.length + 1 : 0;
    const projected = currentLength + (current.length ? 1 : 0) + unit.text.length + prefixLength;
    if (current.length > 0 && projected > size) {
      const previousText = current.map((u) => u.text).join(' ');
      const previousEnd = current[current.length - 1]!.end;
      flush();
      const tail = overlapTail(previousText, overlap);
      if (tail) prefix = { text: tail, start: Math.max(0, previousEnd - tail.length) };
    }
    if (current.length === 0 && prefix) {
      // Shrink the overlap rather than dropping the unit that follows it, and
      // drop it entirely when it would leave a useless fragment of space.
      const available = size - unit.text.length - 1;
      if (prefix.text.length > available) {
        prefix = available >= 120 ? { text: overlapTail(prefix.text, available), start: prefix.start } : null;
      }
    }
    if (current.length === 0 && prefix) {
      current.push({ text: prefix.text, start: prefix.start, end: prefix.start + prefix.text.length });
      currentLength = prefix.text.length;
      prefix = null;
    }
    current.push(unit);
    currentLength += (current.length > 1 ? 1 : 0) + unit.text.length;
  }
  flush();
  return chunks.filter((c) => c.text.trim().length > 0);
}

/**
 * Normalise per-page text and join it while keeping exact page boundaries.
 *
 * Normalising each page separately before joining means the offsets recorded
 * for chunks line up with the page boundaries - page numbers in citations are
 * exact instead of approximate.
 *
 * A provision that runs across a page break (the page ends with a comma or the
 * next page continues in lower case) is joined with a single space instead of a
 * paragraph break, so the paragraph - and therefore the chunk - stays whole.
 */
export function normalizePages(pages: string[]): { text: string; pageBoundaries: number[] } {
  const parts = pages.map((page) => normalizeWhitespace(page));
  const pageBoundaries: number[] = [];
  let text = '';
  parts.forEach((part, i) => {
    if (i > 0) {
      const previous = (parts[i - 1] ?? '').trimEnd();
      const continues = /[,;:]$/.test(previous) || (!/[.!?]/.test(previous.slice(-2)) && /^[a-z(]/.test(part));
      text += continues ? ' ' : '\n\n';
    }
    pageBoundaries.push(text.length);
    text += part;
  });
  return { text, pageBoundaries };
}

/**
 * Approximate 1-based page number for a character offset, using per-page text
 * boundaries captured during PDF extraction. Returns null when page data is
 * unavailable so citations degrade gracefully.
 */
export function pageForOffset(offset: number, pageBoundaries: number[]): number | null {
  if (!pageBoundaries.length) return null;
  for (let i = 0; i < pageBoundaries.length; i += 1) {
    const start = pageBoundaries[i] ?? 0;
    const end = pageBoundaries[i + 1] ?? Number.MAX_SAFE_INTEGER;
    if (offset >= start && offset < end) return i + 1;
  }
  return pageBoundaries.length;
}
