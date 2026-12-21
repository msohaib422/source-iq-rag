/**
 * Hybrid retrieval, reranking and evidence assessment.
 *
 *   question
 *     -> dense vector search (bge-small-en-v1.5)       ─┐
 *     -> lexical search (BM25 / Mongo $text)            ─┴─> Reciprocal Rank Fusion
 *     -> feature reranker (dense, IDF coverage, lexical, ordinal, structure)
 *     -> context construction (dedupe, cap support material, neighbour expansion)
 *
 * Every stage preserves the original ChunkRecord, so chunk ids, document ids,
 * page numbers and source metadata survive into citations unchanged.
 */
import type { Store } from '../db/store.js';
import type { ChunkRecord, ContentKind, ScoredChunk } from '../types/domain.js';
import { embedQuery } from './embeddings.js';
import {
  classifyContent,
  contentKindPrior,
  keyTerms,
  ordinalHeadingStrength,
  referencedInstrument,
  referencedOrdinals,
  shingleJaccard,
  tokenize,
} from './textStructure.js';

export interface RankedChunk extends ScoredChunk {
  denseScore: number | null;
  lexicalScore: number | null;
  fusedScore: number;
  rerankScore: number;
  contentKind: ContentKind;
}

export interface HybridRetrievalOptions {
  userId: string;
  question: string;
  /** Extra lexical query terms (e.g. roman numerals for "Eighth Amendment"). */
  lexicalQuery?: string;
  documentIds?: string[];
  /** Candidates requested from each retriever before fusion. */
  candidateLimit?: number;
  /** Minimum cosine similarity for the dense retriever. */
  minScore?: number;
  /** When false, rank by RRF score only (A/B comparison); defaults to true. */
  rerank?: boolean;
}

export interface HybridRetrievalResult {
  ranked: RankedChunk[];
  denseCount: number;
  lexicalCount: number;
  fusedCount: number;
  queryEmbedding: number[];
  elapsedMs: number;
}

// ---------------------------------------------------------------------------
// Reciprocal Rank Fusion
// ---------------------------------------------------------------------------

interface Fused {
  chunk: ChunkRecord;
  denseScore: number | null;
  lexicalScore: number | null;
  fusedScore: number;
}

export interface FusionList {
  items: ScoredChunk[];
  /** Relative RRF weight (default 1). */
  weight?: number;
  /** Which raw score to attribute to fused items (default: dense for the first list, lexical otherwise). */
  kind?: 'dense' | 'lexical';
}

/** Weighted Reciprocal Rank Fusion (k=60): score = sum weight/(k + rank), rank 1-based. */
export function fuseRRFWeighted(lists: FusionList[], k = 60): Fused[] {
  const map = new Map<string, Fused>();
  lists.forEach((list, listIndex) => {
    const weight = list.weight ?? 1;
    const kind = list.kind ?? (listIndex === 0 ? 'dense' : 'lexical');
    list.items.forEach((item, i) => {
      const contribution = weight / (k + i + 1);
      const existing = map.get(item.chunk.id);
      if (existing) {
        existing.fusedScore += contribution;
        if (kind === 'dense' && existing.denseScore === null) existing.denseScore = item.score;
        if (kind === 'lexical' && existing.lexicalScore === null) existing.lexicalScore = item.score;
      } else {
        map.set(item.chunk.id, {
          chunk: item.chunk,
          denseScore: kind === 'dense' ? item.score : null,
          lexicalScore: kind === 'lexical' ? item.score : null,
          fusedScore: contribution,
        });
      }
    });
  });
  return [...map.values()].sort((a, b) => b.fusedScore - a.fusedScore);
}

/** Two-list RRF (dense + lexical) kept as the simple public form. */
export function fuseRRF(dense: ScoredChunk[], lexical: ScoredChunk[], k = 60): Fused[] {
  return fuseRRFWeighted([{ items: dense, kind: 'dense' }, { items: lexical, kind: 'lexical' }], k);
}

// ---------------------------------------------------------------------------
// Feature reranking
// ---------------------------------------------------------------------------

export interface RerankFeatures {
  dense: number;
  idfCoverage: number;
  lexical: number;
  ordinal: number;
  bigram: number;
  kindPrior: number;
}

/**
 * Weights chosen by an offline grid search over all 20 benchmark questions
 * (Recall/Precision/MRR/nDCG@8, no LLM calls): dense-dominant with structure
 * scored best on nDCG/MRR while keeping the ordinal signal for numbered
 * provisions. See the evaluation report for the comparison table.
 */
export const RERANK_WEIGHTS: Required<Record<keyof RerankFeatures, number>> = {
  dense: 0.45,
  idfCoverage: 0.15,
  lexical: 0.08,
  ordinal: 0.15,
  bigram: 0.05,
  kindPrior: 0.12,
};

function bigrams(tokens: string[]): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i += 1) set.add(`${tokens[i]} ${tokens[i + 1]}`);
  return set;
}

/**
 * Score each fused candidate by query-evidence features. IDF is computed over
 * the candidate pool itself, so terms that are common in this corpus ("state",
 * "congress") matter less than rare ones ("habeas", "quorum").
 */
export function rerankCandidates(
  fused: Fused[],
  question: string,
  weights: Required<Record<keyof RerankFeatures, number>> = RERANK_WEIGHTS,
): RankedChunk[] {
  if (!fused.length) return [];
  const qTerms = keyTerms(question);
  const qBigrams = bigrams(tokenize(question));
  const romans = referencedOrdinals(question);
  const instrument = referencedInstrument(question);

  const tokenSets = fused.map((f) => new Set(tokenize(f.chunk.text)));
  const df = new Map<string, number>();
  for (const set of tokenSets) for (const term of set) df.set(term, (df.get(term) ?? 0) + 1);
  const N = fused.length;
  const idf = (term: string) => Math.log(1 + N / ((df.get(term) ?? 0) + 0.5));
  const totalIdf = qTerms.reduce((sum, t) => sum + idf(t), 0) || 1;

  const maxLexical = Math.max(0, ...fused.map((f) => f.lexicalScore ?? 0));

  return fused
    .map((f, i) => {
      const tokens = tokenSets[i]!;
      const present = qTerms.filter((t) => tokens.has(t));
      const idfCoverage = present.reduce((sum, t) => sum + idf(t), 0) / totalIdf;
      const chunkBigrams = bigrams([...tokens]);
      let shared = 0;
      for (const bg of qBigrams) if (chunkBigrams.has(bg)) shared += 1;
      const bigram = qBigrams.size ? shared / qBigrams.size : 0;
      const kind: ContentKind = f.chunk.contentKind ?? classifyContent(f.chunk.text);

      const features: RerankFeatures = {
        dense: Math.max(0, Math.min(1, f.denseScore ?? 0)),
        idfCoverage,
        lexical: maxLexical > 0 ? (f.lexicalScore ?? 0) / maxLexical : 0,
        ordinal: ordinalHeadingStrength(f.chunk.text, romans, instrument),
        bigram,
        kindPrior: contentKindPrior(kind),
      };
      const rerankScore =
        weights.dense * features.dense +
        weights.idfCoverage * features.idfCoverage +
        weights.lexical * features.lexical +
        weights.ordinal * features.ordinal +
        weights.bigram * features.bigram +
        weights.kindPrior * features.kindPrior;

      return {
        chunk: f.chunk,
        score: f.denseScore ?? f.lexicalScore ?? 0,
        denseScore: f.denseScore,
        lexicalScore: f.lexicalScore,
        fusedScore: f.fusedScore,
        rerankScore,
        contentKind: kind,
      };
    })
    .sort((a, b) => b.rerankScore - a.rerankScore);
}

// ---------------------------------------------------------------------------
// Hybrid retrieval
// ---------------------------------------------------------------------------

export async function hybridRetrieve(
  store: Store,
  options: HybridRetrievalOptions,
): Promise<HybridRetrievalResult> {
  const started = Date.now();
  const candidateLimit = options.candidateLimit ?? 50;
  const queryEmbedding = await embedQuery(options.question);

  // Targeted ordinal queries ("article viii", "viii") give the provision text a
  // way in even when neither dense similarity nor the full question's keywords
  // rank it: the heading is the only place the numeral is written.
  const romans = referencedOrdinals(options.question);
  const targetedQueries = romans.length ? [`article ${romans.join(' ')}`, romans.join(' ')] : [];

  const [dense, lexical, ...targetedLists] = await Promise.all([
    store.vectorSearch({
      userId: options.userId,
      queryEmbedding,
      limit: candidateLimit,
      numCandidates: Math.max(150, candidateLimit * 10),
      ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
      ...(options.minScore !== undefined ? { minScore: options.minScore } : {}),
    }),
    store.lexicalSearch({
      userId: options.userId,
      query: options.lexicalQuery ?? options.question,
      limit: candidateLimit,
      ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
    }),
    ...targetedQueries.map((query) =>
      store.lexicalSearch({
        userId: options.userId,
        query,
        limit: 8,
        ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
      }),
    ),
  ]);

  const targeted: ScoredChunk[] = [];
  const seen = new Set<string>();
  for (const list of targetedLists) {
    for (const item of list) {
      if (seen.has(item.chunk.id)) continue;
      seen.add(item.chunk.id);
      targeted.push(item);
    }
  }

  const fused = fuseRRFWeighted([
    { items: dense, kind: 'dense' },
    { items: lexical, kind: 'lexical' },
    ...(targeted.length ? [{ items: targeted, kind: 'lexical' as const, weight: 0.7 }] : []),
  ]);
  const ranked =
    options.rerank === false
      ? fused
          .map((f) => ({
            chunk: f.chunk,
            score: f.denseScore ?? f.lexicalScore ?? 0,
            denseScore: f.denseScore,
            lexicalScore: f.lexicalScore,
            fusedScore: f.fusedScore,
            rerankScore: f.fusedScore,
            contentKind: f.chunk.contentKind ?? classifyContent(f.chunk.text),
          }))
          .sort((a, b) => b.rerankScore - a.rerankScore)
      : rerankCandidates(fused, options.question);
  return {
    ranked,
    denseCount: dense.length,
    lexicalCount: lexical.length,
    fusedCount: fused.length,
    queryEmbedding,
    elapsedMs: Date.now() - started,
  };
}

// ---------------------------------------------------------------------------
// Evidence assessment (CRAG grading)
// ---------------------------------------------------------------------------

export type EvidenceGrade = 'SUFFICIENT' | 'PARTIAL' | 'WEAK' | 'NONE';

export interface EvidenceAssessment {
  grade: EvidenceGrade;
  /** IDF-weighted share of question terms present in the top chunks (0-1). */
  coverage: number;
  denseMax: number;
  supportingChunks: number;
  reason: string;
}

/** How many top chunks are inspected when judging evidence coverage. */
const EVIDENCE_WINDOW = 3;

export function assessEvidence(
  ranked: RankedChunk[],
  question: string,
  thresholds: { correct: number; ambiguous: number },
): EvidenceAssessment {
  if (!ranked.length) {
    return { grade: 'NONE', coverage: 0, denseMax: 0, supportingChunks: 0, reason: 'no chunks retrieved' };
  }
  const qTerms = keyTerms(question);
  // Evidence sufficiency is judged on primary provisions first: an index entry
  // that merely lists a term is not evidence that the provision was retrieved.
  const primary = ranked.filter((r) => r.contentKind === 'primary');
  const window = (primary.length ? primary : ranked).slice(0, EVIDENCE_WINDOW);
  const windowTokens = window.map((r) => new Set(tokenize(r.chunk.text)));

  // IDF over the candidate pool so common legal vocabulary does not count as evidence.
  const df = new Map<string, number>();
  for (const r of ranked) for (const t of new Set(tokenize(r.chunk.text))) df.set(t, (df.get(t) ?? 0) + 1);
  const N = ranked.length;
  const idf = (t: string) => Math.log(1 + N / ((df.get(t) ?? 0) + 0.5));
  // Terms that occur nowhere in the candidate pool cannot be retrieved by any
  // ranker, so they are excluded from the coverage denominator instead of
  // counting as permanently missing evidence.
  const gradeable = qTerms.filter((t) => (df.get(t) ?? 0) > 0);
  const totalIdf = gradeable.reduce((sum, t) => sum + idf(t), 0) || 1;

  const present = gradeable.filter((t) => windowTokens.some((set) => set.has(t)));
  const coverage = gradeable.length ? present.reduce((sum, t) => sum + idf(t), 0) / totalIdf : 0;
  const denseMax = Math.max(0, ...ranked.map((r) => r.denseScore ?? 0));
  const supportingChunks = window.filter((r) => {
    const tokens = new Set(tokenize(r.chunk.text));
    return qTerms.some((t) => tokens.has(t));
  }).length;

  let grade: EvidenceGrade;
  let reason: string;
  if (coverage >= 0.6 && denseMax >= thresholds.correct) {
    grade = 'SUFFICIENT';
    reason = `coverage ${coverage.toFixed(2)}, max cosine ${denseMax.toFixed(3)}`;
  } else if (coverage >= 0.35 || denseMax >= thresholds.ambiguous) {
    grade = 'PARTIAL';
    reason = `partial coverage ${coverage.toFixed(2)}, max cosine ${denseMax.toFixed(3)}`;
  } else {
    grade = 'WEAK';
    reason = `weak coverage ${coverage.toFixed(2)}, max cosine ${denseMax.toFixed(3)}`;
  }

  // A question that names a specific numbered provision is only sufficiently
  // supported when that provision is actually among the evidence.
  const romans = referencedOrdinals(question);
  const instrument = referencedInstrument(question);
  if (
    grade === 'SUFFICIENT' &&
    romans.length &&
    !window.some((r) => ordinalHeadingStrength(r.chunk.text, romans, instrument) >= 0.8)
  ) {
    grade = 'PARTIAL';
    reason = `${reason}; named provision ${romans.join('/')} not retrieved`;
  }
  return { grade, coverage, denseMax, supportingChunks, reason };
}

// ---------------------------------------------------------------------------
// Context construction
// ---------------------------------------------------------------------------

export interface ContextOptions {
  maxChunks: number;
  maxChars: number;
  /** Cap on non-primary chunks (index/toc/front matter) in the context. */
  maxNonPrimary?: number;
  /** Whether a neighbour chunk may be pulled in to complete a provision. */
  expandNeighbours?: boolean;
  /** Roman numerals explicitly named by the question (provision anchoring). */
  preferredOrdinals?: string[];
  /** What the numerals refer to; disambiguates article vs amendment headings. */
  ordinalInstrument?: 'amendment' | 'article' | 'any';
  /** Drop trailing context below this fraction of the top rerank score. */
  minRelativeScore?: number;
}

export interface ContextSelection {
  selected: RankedChunk[];
  droppedDuplicates: number;
  droppedNonPrimary: number;
  expandedNeighbours: number;
  totalChars: number;
}

function isDuplicate(a: string, b: string): boolean {
  return shingleJaccard(a, b, 5) >= 0.85;
}

/**
 * Turn the reranked pool into the final context:
 *  - near-duplicate chunks are collapsed,
 *  - primary provisions are preferred while a quota keeps some support material,
 *  - a chunk that ends mid-provision pulls in its neighbour from the pool,
 *  - the whole context respects a character budget.
 */
export function buildContext(ranked: RankedChunk[], options: ContextOptions): ContextSelection {
  const maxNonPrimary = options.maxNonPrimary ?? Math.max(1, Math.floor(options.maxChunks / 3));
  const selected: RankedChunk[] = [];
  let nonPrimary = 0;
  let chars = 0;
  let droppedDuplicates = 0;
  let droppedNonPrimary = 0;
  let expandedNeighbours = 0;

  const tryAdd = (candidate: RankedChunk, isExpansion = false): boolean => {
    if (selected.length >= options.maxChunks) return false;
    if (selected.some((s) => s.chunk.id === candidate.chunk.id)) return false;
    if (selected.some((s) => isDuplicate(s.chunk.text, candidate.chunk.text))) {
      droppedDuplicates += 1;
      return false;
    }
    const isPrimary = candidate.contentKind === 'primary';
    if (!isExpansion && !isPrimary && nonPrimary >= maxNonPrimary) {
      droppedNonPrimary += 1;
      return false;
    }
    if (chars + candidate.chunk.text.length > options.maxChars && selected.length > 0) return false;
    selected.push(candidate);
    if (!isPrimary) nonPrimary += 1;
    chars += candidate.chunk.text.length;
    return true;
  };

  // Provision anchoring: when the question names a numbered provision, reserve
  // a slot for the authoritative primary chunk carrying that heading - an index
  // entry that merely mentions the number is never an anchor.
  const instrument = options.ordinalInstrument ?? 'any';
  for (const roman of (options.preferredOrdinals ?? []).slice(0, 2)) {
    const candidates = ranked
      .filter((r) => r.contentKind === 'primary')
      .map((r) => ({ r, strength: ordinalHeadingStrength(r.chunk.text, [roman], instrument) }))
      .filter((c) => c.strength > 0)
      .sort((a, b) => b.strength - a.strength || b.r.rerankScore - a.r.rerankScore);
    const anchor = candidates[0]?.r;
    if (anchor && !selected.some((s) => s.chunk.id === anchor.chunk.id)) tryAdd(anchor);
  }

  let expandedParents = 0;
  for (const candidate of ranked) {
    if (selected.length >= options.maxChunks) break;
    const added = tryAdd(candidate);
    if (!added || options.expandNeighbours === false || expandedParents >= 2) continue;
    // A chunk that starts or ends mid-provision is part of a larger provision:
    // complete it in both directions from the same document (primary only),
    // while the evidence strength of the neighbour is comparable.
    const text = candidate.chunk.text;
    const endsMidProvision = !/[.!?;:'")\]]\s*$/.test(text.slice(-60));
    const startsMidProvision = /^[a-z]/.test(text.trim());
    if (!endsMidProvision && !startsMidProvision) continue;
    expandedParents += 1;
    for (const ordinal of [candidate.chunk.ordinal - 1, candidate.chunk.ordinal + 1]) {
      if (selected.length >= options.maxChunks) break;
      const neighbour = ranked.find(
        (r) =>
          r.chunk.documentId === candidate.chunk.documentId &&
          r.chunk.ordinal === ordinal &&
          r.contentKind === 'primary' &&
          !selected.some((s) => s.chunk.id === r.chunk.id),
      );
      if (!neighbour || neighbour.rerankScore < candidate.rerankScore * 0.55) continue;
      const before = selected.length;
      if (tryAdd({ ...neighbour, rerankScore: neighbour.rerankScore * 0.95 }, true)) {
        if (selected.length > before) expandedNeighbours += 1;
      }
    }
  }

  // Evidence elbow: trailing context far weaker than the best evidence is
  // padding, not evidence - drop it (but never shrink below three chunks).
  const topScore = selected[0]?.rerankScore ?? 0;
  const floor = topScore * (options.minRelativeScore ?? 0.55);
  while (selected.length > 3 && (selected[selected.length - 1]?.rerankScore ?? 0) < floor) {
    const removed = selected.pop();
    if (removed && removed.contentKind !== 'primary') nonPrimary -= 1;
    if (removed) chars -= removed.chunk.text.length;
  }

  return { selected, droppedDuplicates, droppedNonPrimary, expandedNeighbours, totalChars: chars };
}
