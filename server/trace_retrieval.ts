/**
 * Read-only retrieval trace for one question (debug aid, not part of the app).
 *   npx tsx trace_retrieval.ts "<question>" <relevantOrdinal>
 */
import { MongoStore } from './src/db/mongo.js';
import { embedQuery } from './src/services/embeddings.js';
import { assessEvidence, fuseRRFWeighted, rerankCandidates } from './src/services/retrieval.js';
import { keyTerms, referencedOrdinals } from './src/services/textStructure.js';

const question = process.argv[2] ?? 'What are the three constitutional qualifications for serving as a Senator?';
const relevantOrdinal = Number(process.argv[3] ?? 24);
const DOC = '6b23c1a84aff64c0d637a0d7';

const store = new MongoStore();
await store.init();
const userId = (await store.findUserByEmail('public-workspace@sourceiq.local'))!.id;

const queryEmbedding = await embedQuery(question);
const dense = await store.vectorSearch({ userId, queryEmbedding, limit: 100, numCandidates: 1000, documentIds: [DOC] });
const lexical = await store.lexicalSearch({ userId, query: question, limit: 100, documentIds: [DOC] });
const romans = referencedOrdinals(question);
const targeted = romans.length
  ? await store.lexicalSearch({ userId, query: `article ${romans.join(' ')}`, limit: 8, documentIds: [DOC] })
  : [];

const pos = (list: { chunk: { ordinal: number } }[]) => list.findIndex((x) => x.chunk.ordinal === relevantOrdinal);
console.log('question:', question);
console.log('key terms:', keyTerms(question), '| romans:', romans);
console.log('dense count:', dense.length, '| relevant position:', pos(dense));
console.log('lexical count:', lexical.length, '| relevant position:', pos(lexical));
console.log('targeted count:', targeted.length, '| relevant position:', pos(targeted));

const fused = fuseRRFWeighted([
  { items: dense, kind: 'dense' },
  { items: lexical, kind: 'lexical' },
  ...(targeted.length ? [{ items: targeted, kind: 'lexical' as const, weight: 0.7 }] : []),
]);
console.log('fused count:', fused.length, '| relevant position:', pos(fused));

const ranked = rerankCandidates(fused, question);
const relevantRank = ranked.findIndex((r) => r.chunk.ordinal === relevantOrdinal);
console.log('reranked count:', ranked.length, '| relevant position:', relevantRank);
console.log('\nTop 12 reranked:');
for (const r of ranked.slice(0, 12)) {
  console.log(`  #${ranked.indexOf(r) + 1} ord ${r.chunk.ordinal} p${r.chunk.page} kind=${r.contentKind} dense=${(r.denseScore ?? 0).toFixed(3)} lex=${(r.lexicalScore ?? 0).toFixed(2)} fused=${r.fusedScore.toFixed(4)} rerank=${r.rerankScore.toFixed(4)} :: ${r.chunk.text.slice(0, 70).replace(/\n/g, ' ')}`);
}
const rel = ranked[relevantRank];
if (rel) {
  console.log(`\nRelevant chunk ord ${relevantOrdinal}: dense=${rel.denseScore} lex=${rel.lexicalScore} fused=${rel.fusedScore} rerank=${rel.rerankScore} kind=${rel.contentKind}`);
  const q = keyTerms(question);
  const tokens = new Set(rel.chunk.text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/));
  console.log('  query terms present:', q.filter((t) => tokens.has(t)), 'of', q);
}
console.log('\nAssessment:', assessEvidence(ranked, question, { correct: 0.35, ambiguous: 0.2 }));
await store.close();
