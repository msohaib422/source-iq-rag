/**
 * Text-structure analysis shared by retrieval, reranking and evaluation.
 *
 * Everything here is document-agnostic: content-kind classification, running
 * header/footer detection, key-term extraction, ordinal expansion and sentence
 * splitting work on any PDF-extracted prose, not just the Constitution.
 */
import type { ContentKind } from '../types/domain.js';

export type { ContentKind };

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
  'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those', 'it', 'its', 'as', 'by', 'from', 'how',
  'what', 'when', 'where', 'which', 'who', 'whom', 'why', 'do', 'does', 'did', 'can', 'could', 'will', 'would',
  'should', 'shall', 'may', 'might', 'must', 'i', 'you', 'we', 'they', 'he', 'she', 'his', 'her', 'their', 'our',
  'your', 'my', 'me', 'us', 'them', 'about', 'into', 'over', 'under', 'there', 'here', 'so', 'not', 'no', 'yes',
  'according', 'constitution', 'constitutional', 'document', 'passage', 'passages', 'text', 'provided', 'given',
  'say', 'says', 'said', 'state', 'states', 'united',
]);

/** Light suffix stripper so "declined" / "decline" / "declining" collide. */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && w.endsWith('ied')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s')) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

/** Content tokens: lowercased, stop-words removed, stemmed. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t))
    .map(stem);
}

/** Distinct content terms of a question, in first-seen order. */
export function keyTerms(text: string): string[] {
  return [...new Set(tokenize(text))];
}

/** Split prose into sentences without losing abbreviations like "U.S." or "No." */
export function splitSentences(text: string): string[] {
  const parts = text
    .split(/\n{2,}/)
    .flatMap((paragraph) => paragraph.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z[("'])/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return parts.length ? parts : [text.trim()].filter(Boolean);
}

/** Character n-shingle Jaccard similarity - cheap near-duplicate detection. */
export function shingleJaccard(a: string, b: string, n = 5): number {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const x = norm(a);
  const y = norm(b);
  if (x === y) return 1;
  if (x.length < n || y.length < n) return 0;
  const shingles = (s: string) => {
    const set = new Set<string>();
    for (let i = 0; i + n <= s.length; i += 1) set.add(s.slice(i, i + n));
    return set;
  };
  const sx = shingles(x);
  const sy = shingles(y);
  let inter = 0;
  for (const s of sx) if (sy.has(s)) inter += 1;
  const union = sx.size + sy.size - inter;
  return union === 0 ? 0 : inter / union;
}

// ---------------------------------------------------------------------------
// Content kind: primary text vs. index / TOC / front matter
// ---------------------------------------------------------------------------

/**
 * Classify a chunk by its structure.
 *
 * Analytical indexes are dense lines of dotted leaders ("Habeas corpus .... 1
 * 9 2") - a shape that is extremely rare in ordinary prose. A table of contents
 * looks similar but is anchored by a "Contents" heading near the start. Short
 * pages without full sentences are front matter (title pages, GPO print
 * metadata). Everything else is treated as primary text.
 */
export function classifyContent(text: string): ContentKind {
  const trimmed = text.trim();
  if (!trimmed) return 'other';
  const lines = trimmed.split('\n').filter((l) => l.trim().length > 0);
  const dotLines = lines.filter((l) => /\.{5,}/.test(l)).length;
  const dotRuns = (trimmed.match(/\.{5,}/g) ?? []).length;
  const sentenceEnds = (trimmed.match(/[.!?](?=\s|$)/g) ?? []).length;
  const head = trimmed.slice(0, 400);
  const letters = trimmed.replace(/[^A-Za-z]/g, '');
  const upperRatio = letters ? letters.replace(/[^A-Z]/g, '').length / letters.length : 0;

  // Dotted leaders are the index/TOC signature - prose almost never has two
  // runs of five dots. Both are useful for discovery but are not provisions.
  if (dotRuns >= 2 || dotLines >= 2) {
    if (/\b(contents|table of contents)\b/i.test(head) && !/\bindex\b/i.test(head)) return 'toc';
    return 'index';
  }
  if (/\b(table of contents|contents)\b/i.test(head) && lines.length > 3 && /\d+\s*$/.test(lines[1] ?? '')) {
    return 'toc';
  }
  // Short, mostly-uppercase pages without full sentences are front matter.
  if (sentenceEnds < 2 && trimmed.length < 500 && upperRatio > 0.35) return 'frontmatter';
  return 'primary';
}

/** Prior used by the reranker: primary evidence is preferred, not exclusive. */
export function contentKindPrior(kind: ContentKind): number {
  switch (kind) {
    case 'primary':
      return 1;
    case 'frontmatter':
      return 0.55;
    case 'toc':
      return 0.45;
    case 'index':
      return 0.5;
    default:
      return 0.6;
  }
}

// ---------------------------------------------------------------------------
// Running headers / footers
// ---------------------------------------------------------------------------

/**
 * Remove repeated page furniture (running headers, footers, GPO print stamps).
 *
 * A line is furniture when a digit-normalised version of it appears on at least
 * 15% of pages (minimum 3) and it is short. Normalising digits first means
 * "VerDate ... 11:19 Dec 10, 2007 Jkt 036932 ... Frm 00015" and its sibling on
 * the next page collapse to the same signature. Nothing is removed from a page
 * where the line occurs only once.
 */
export function stripRunningHeaders(pageTexts: string[]): string[] {
  const total = pageTexts.length;
  if (total < 3) return pageTexts;
  const signature = (line: string) =>
    line
      .toLowerCase()
      .replace(/\d+/g, '#')
      .replace(/\s+/g, ' ')
      .trim();
  const counts = new Map<string, number>();
  const perPage = pageTexts.map((page) => new Set(page.split('\n').map(signature).filter(Boolean)));
  for (const set of perPage) for (const sig of set) counts.set(sig, (counts.get(sig) ?? 0) + 1);
  const threshold = Math.max(3, Math.ceil(total * 0.15));

  const isPageNumber = (line: string) => /^\s*[\(\[]?\d{1,3}[\)\]]?\s*$/.test(line);
  const isContinuation = (line: string) => /^\s*(continued|cont\.)\s*$/i.test(line);

  return pageTexts.map((page, i) => {
    const kept = page
      .split('\n')
      .filter((line) => {
        if (!line.trim()) return true;
        if (isPageNumber(line) || isContinuation(line)) return false;
        const sig = signature(line);
        if (!sig || line.trim().length > 120) return true;
        return (counts.get(sig) ?? 0) < threshold;
      })
      .join('\n');
    // A page that was nothing but furniture becomes empty, not garbage.
    return perPage[i]?.size ? kept : page;
  });
}

// ---------------------------------------------------------------------------
// Ordinals: "Eighth Amendment" -> VIII
// ---------------------------------------------------------------------------

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI',
  'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI', 'XXVII'];

const ORDINAL_WORDS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
  eighteenth: 18, nineteenth: 19, twentieth: 20, 'twenty-first': 21, 'twenty-second': 22, 'twenty-third': 23,
  'twenty-fourth': 24, 'twenty-fifth': 25, 'twenty-sixth': 26, 'twenty-seventh': 27,
};

/**
 * Roman numerals referenced by a question ("Eighth Amendment" -> VIII,
 * "Article V" -> V, "14th amendment" -> XIV). Used to recognise chunks whose
 * heading carries the same number.
 */
export function referencedOrdinals(question: string): string[] {
  const found = new Set<string>();
  const q = question.toLowerCase();
  for (const [word, n] of Object.entries(ORDINAL_WORDS)) {
    if (new RegExp(`\\b${word.replace('-', '[\\s-]?')}\\b`).test(q)) found.add(ROMAN[n - 1] ?? '');
  }
  for (const m of q.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)\b/g)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 27) found.add(ROMAN[n - 1] ?? '');
  }
  for (const m of q.matchAll(/\barticle\s+([ivx]{1,6})\b/g)) {
    const r = (m[1] ?? '').toUpperCase();
    if (ROMAN.includes(r)) found.add(r);
  }
  found.delete('');
  return [...found];
}

/** Does the chunk contain a provision heading with one of these numerals? */
export function containsOrdinalProvision(text: string, romans: string[]): boolean {
  return ordinalHeadingStrength(text, romans, 'any') > 0;
}

export type OrdinalInstrument = 'amendment' | 'article' | 'any';

/** Which kind of numbered instrument the question names. */
export function referencedInstrument(question: string): OrdinalInstrument {
  if (/\bamendments?\b/i.test(question)) return 'amendment';
  if (/\barticles?\b/i.test(question)) return 'article';
  return 'any';
}

/**
 * How strongly a chunk's heading matches a referenced numeral, given the
 * instrument the question names.
 *
 * In annotated legal editions the original articles and the later amendments
 * both carry "ARTICLE <N>" headings; amendments are commonly bracketed
 * ("ARTICLE [V.]") to mark inserted text. So when the question asks about an
 * *amendment*, a bracketed heading is the stronger match, and vice versa.
 * Returns 0-1 (0 = no heading match).
 */
export function ordinalHeadingStrength(text: string, romans: string[], instrument: OrdinalInstrument): number {
  if (!romans.length) return 0;
  let best = 0;
  for (const r of romans) {
    const escaped = r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const bracketed = new RegExp(`ARTICLE\\s*\\[\\s*${escaped}\\s*[.\\]]`, 'i').test(text);
    const plain = new RegExp(`ARTICLE\\s+${escaped}\\s*[.\\]]`, 'i').test(text);
    const amendmentWord = new RegExp(`AMENDMENT\\s+${escaped}\\b`, 'i').test(text);
    let strength = 0;
    if (instrument === 'amendment') strength = bracketed || amendmentWord ? 1 : plain ? 0.4 : 0;
    else if (instrument === 'article') strength = plain ? 1 : bracketed ? 0.4 : 0;
    else strength = bracketed || plain || amendmentWord ? 1 : 0;
    best = Math.max(best, strength);
  }
  return best;
}

/** Numbers/figures in a text, ignoring citation markers like [1] or 【2】. */
export function extractNumbers(text: string): string[] {
  return (text
    // Citation markers are references, not figures.
    .replace(/[\[［【]\s*\d{1,2}\s*[\]］】]/g, ' ')
    // Parenthesised list ordinals "(1)", "(2)" are enumeration, not facts.
    .replace(/\(\s*\d{1,2}\s*\)/g, ' ')
    .match(/\d[\d,.]*/g) ?? [])
    .map((n) => n.replace(/[.,]$/, ''));
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Spell an integer (0-999,999) the way legal prose does: "twenty five". */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return String(n);
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberToWords(n % 100)}` : ''}`;
  return `${numberToWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${numberToWords(n % 1000)}` : ''}`;
}

/** Digit and word spellings of a figure: "25" -> ["25", "twenty five"]. */
export function numberVariants(raw: string): string[] {
  const cleaned = raw.replace(/,/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return [raw];
  const words = numberToWords(n);
  return [...new Set([raw, cleaned, words, words.replace(/ /g, '-')])];
}

/** Does the text state this figure, in digits or in words? */
export function containsNumber(text: string, raw: string): boolean {
  const lower = text.toLowerCase().replace(/[–—]/g, '-');
  return numberVariants(raw).some((variant) => {
    if (/^\d/.test(variant)) return new RegExp(`(^|\\D)${variant}(\\D|$)`).test(lower);
    return lower.includes(variant.toLowerCase());
  });
}

/** Content words of a question, unstemmed, for snippet centring. */
export function focusWords(text: string): string[] {
  return [...new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOP_WORDS.has(t)),
  )];
}

/**
 * Sanitise a natural-language question for MongoDB's `$text` operator.
 *
 * $text interprets quotes as phrase markers, `-` as negation and words like
 * "or" as boolean operators. A user question is none of those, so the
 * operators are stripped and the remaining words searched as one OR-list.
 */
export function toMongoTextQuery(question: string): string {
  return question
    .replace(/["'`“”‘’\-–—()[\]]/g, ' ')
    .replace(/\b(and|or|not)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
