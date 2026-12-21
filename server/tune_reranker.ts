/**
 * Offline reranker weight search - retrieval only, no LLM calls.
 *
 * For each of the original 20 questions it caches the dense/lexical/targeted
 * lists once, then replays fusion + reranking + context selection for every
 * candidate weight set, scoring Recall@8, Precision@8, MRR and nDCG@8 against
 * the ground-truth relevant chunk ids. The best configuration is chosen on the
 * aggregate across all 20 questions, never on a single question.
 */
import { MongoStore } from './src/db/mongo.js';
import { embedQuery } from './src/services/embeddings.js';
import {
  buildContext,
  fuseRRFWeighted,
  rerankCandidates,
  type FusionList,
  type RerankFeatures,
} from './src/services/retrieval.js';
import { keyTerms, referencedOrdinals } from './src/services/textStructure.js';
import { mrr as computeMrr, ndcgAtK, precisionAtK, recallAtK } from './src/services/evaluation.js';
import fs from 'node:fs';

interface Item { question: string; relevantChunkIds: string[] }
const payload = JSON.parse(fs.readFileSync('/tmp/opencode/constitution/bench_cycle2.json', 'utf8')) as { documentIds: string[]; items: Item[] };
const DOCS = payload.documentIds;

const store = new MongoStore();
await store.init();
const userId = (await store.findUserByEmail('public-workspace@sourceiq.local'))!.id;

console.log(`caching candidate lists for ${payload.items.length} questions ...`);
const cached = [];
for (const item of payload.items) {
  const qe = await embedQuery(item.question);
  const dense = await store.vectorSearch({ userId, queryEmbedding: qe, limit: 100, numCandidates: 1000, documentIds: DOCS });
  const lexical = await store.lexicalSearch({ userId, query: item.question, limit: 100, documentIds: DOCS });
  const romans = referencedOrdinals(item.question);
  const targeted = romans.length
    ? await store.lexicalSearch({ userId, query: `article ${romans.join(' ')}`, limit: 8, documentIds: DOCS })
    : [];
  cached.push({ item, dense, lexical, targeted });
}

type Weights = Required<Record<keyof RerankFeatures, number>>;
const configs: { name: string; weights: Weights }[] = [
  { name: 'current', weights: { dense: 0.33, idfCoverage: 0.22, lexical: 0.12, ordinal: 0.15, bigram: 0.08, kindPrior: 0.1 } },
  { name: 'dense-heavy', weights: { dense: 0.45, idfCoverage: 0.15, lexical: 0.1, ordinal: 0.12, bigram: 0.06, kindPrior: 0.12 } },
  { name: 'balanced', weights: { dense: 0.4, idfCoverage: 0.18, lexical: 0.1, ordinal: 0.13, bigram: 0.07, kindPrior: 0.12 } },
  { name: 'semantic', weights: { dense: 0.5, idfCoverage: 0.12, lexical: 0.08, ordinal: 0.12, bigram: 0.06, kindPrior: 0.12 } },
  { name: 'dense+structure', weights: { dense: 0.45, idfCoverage: 0.15, lexical: 0.08, ordinal: 0.15, bigram: 0.05, kindPrior: 0.12 } },
  { name: 'no-bigram', weights: { dense: 0.4, idfCoverage: 0.22, lexical: 0.12, ordinal: 0.14, bigram: 0, kindPrior: 0.12 } },
  { name: 'rrf-only', weights: { dense: 0.34, idfCoverage: 0, lexical: 0, ordinal: 0, bigram: 0, kindPrior: 0 } },
];

const results = [];
for (const { name, weights } of configs) {
  const per = [];
  for (const { item, dense, lexical, targeted } of cached) {
    const lists: FusionList[] = [
      { items: dense, kind: 'dense' },
      { items: lexical, kind: 'lexical' },
      ...(targeted.length ? [{ items: targeted, kind: 'lexical' as const, weight: 0.7 }] : []),
    ];
    const ranked = rerankCandidates(fuseRRFWeighted(lists), item.question, weights);
    const ctx = buildContext(ranked, {
      maxChunks: 8,
      maxChars: 9000,
      expandNeighbours: true,
      preferredOrdinals: referencedOrdinals(item.question),
    }).selected;
    per.push({
      recall: recallAtK(ctx, item.relevantChunkIds, 8),
      precision: precisionAtK(ctx, item.relevantChunkIds, 8),
      mrr: computeMrr(ctx, item.relevantChunkIds),
      ndcg: ndcgAtK(ctx, item.relevantChunkIds, 8),
    });
  }
  const mean = (k: 'recall' | 'precision' | 'mrr' | 'ndcg') => per.reduce((s, p) => s + p[k], 0) / per.length;
  results.push({ name, recall: mean('recall'), precision: mean('precision'), mrr: mean('mrr'), ndcg: mean('ndcg') });
}

results.sort((a, b) => b.ndcg - a.ndcg);
console.log('\nconfig            recall@8  precision@8  mrr     ndcg@8');
for (const r of results) {
  console.log(
    `${r.name.padEnd(17)} ${r.recall.toFixed(3).padStart(6)} ${r.precision.toFixed(3).padStart(10)} ${r.mrr.toFixed(3).padStart(8)} ${r.ndcg.toFixed(3).padStart(8)}`,
  );
}
await store.close();
