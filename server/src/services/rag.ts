/**
 * Retrieval-augmented generation pipeline.
 *
 * Flow:
 *   question
 *     -> classifyIntent()        (small talk never touches the knowledge base)
 *     -> hybridRetrieve()        (dense + lexical, RRF fusion, feature reranking)
 *     -> assessEvidence()        (CRAG: SUFFICIENT / PARTIAL / WEAK / NONE)
 *         |- corrective rewrite + retrieval when evidence is insufficient
 *         `- abstain when it stays unavailable (probe says retrieval failure)
 *     -> buildContext()          (dedupe, cap support material, expand neighbours)
 *     -> buildPrompt()           (numbered, citation-friendly context blocks)
 *     -> llm.completeDetailed()  (usage captured when the provider reports it)
 *     -> validateCitations()     (every marker checked against its chunk)
 *     -> verifyClaims()          (Self-RAG reflection; bounded corrective retry)
 *     -> AnswerResult + PipelineMeta (persisted by the evaluation service)
 */
import { env } from '../config/env.js';
import type { Store } from '../db/store.js';
import type {
  AnswerStatus,
  ChunkRecord,
  Citation,
  CitationValidation,
  RetrievalCandidate,
  ScoredChunk,
} from '../types/domain.js';
import type { LlmUsage } from './llm/types.js';
import { embedQuery } from './embeddings.js';
import { getLlmProvider, type LlmProvider } from './llm/index.js';
import { applyCleanResponseFormatting, CleanResponseFormatter } from './formatting.js';
import { FALLBACK_REPLY } from './fallback.js';
import { getRagConfig } from './ragConfig.js';
import {
  assessEvidence,
  buildContext,
  hybridRetrieve,
  type EvidenceGrade,
  type RankedChunk,
} from './retrieval.js';
import { validateCitations } from './citation.js';
import { classifyAnswerStatus, questionCoverage, verifyClaims, type ClaimVerdict } from './grounding.js';
import { classifyContent, focusWords, keyTerms, referencedInstrument, referencedOrdinals, tokenize } from './textStructure.js';

/** Version of the answering prompt + pipeline behaviour, persisted with evaluations. */
export const PROMPT_VERSION = 'sourceiq-rag-v3';

export const SYSTEM_PROMPT = [
  'You are SourceIQ, a professional and friendly research assistant. Answer the user\'s question in your own natural words using only the numbered source passages provided with it.',
  '',
  'How to answer:',
  '- Lead with a direct answer to what was asked, then add explanation or context only when it helps. Match the length to the question: a sentence or two for a simple fact, a clear, well-structured explanation for a complex or multi-part question.',
  '- Write original, conversational prose. Understand and synthesise the passages rather than reproducing them: combine related information from several passages when useful, and do not copy long stretches verbatim.',
  '- Preserve important facts, figures, dates, names and legal references exactly as the passages state them. Never mention passage numbers as labels, relevance scores, chunk terms, or how many sources you used.',
  '',
  'Grounding and honesty:',
  '- Use only information contained in the numbered passages. Do not draw on outside or pretrained knowledge, and never guess a date, figure, name, policy or procedure.',
  '- If the passages do not contain enough information to answer, reply with exactly: "I\'d be happy to help! This information isn\'t available just yet, but stay tuned for future updates. Could you share a little more detail about what you\'re looking for?" Never claim the information is absent from the document itself - you only see retrieved passages, not the whole document.',
  '- When a question has several parts, answer every part the passages support and clearly note any part they do not cover.',
  '',
  'Citations:',
  '- Place a bracketed passage number such as [1] or [2][3] directly beside each claim it supports, citing only passages that actually back that claim. Never invent a passage number.',
  '- Do not add a Sources, References, Bibliography or similar section, and do not narrate the citations in prose. End the answer after its final sentence; the application renders the source list separately.',
].join('\n');

export interface RetrieveOptions {
  userId: string;
  question: string;
  documentIds?: string[];
  limit?: number;
  minScore?: number;
}

// ---------------------------------------------------------------------------
// Intent
// ---------------------------------------------------------------------------

export type SmallTalkKind = 'greeting' | 'wellbeing' | 'thanks' | 'farewell' | 'affirmation' | 'identity';

export type ChatIntent =
  /** Pure pleasantry: answer directly, never touch the knowledge base. */
  | { kind: 'conversational'; smallTalk: SmallTalkKind }
  /** Too vague to act on (there is no history to resolve it against). */
  | { kind: 'unclear' }
  /** A factual question, optionally opening with a greeting. */
  | { kind: 'knowledge'; greeting: SmallTalkKind | null };

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GREETING_TOKENS = new Set([
  'hi', 'hello', 'hey', 'hiya', 'heyya', 'yo', 'greetings', 'greeting', 'howdy',
  'morning', 'afternoon', 'evening', 'namaste', 'hola', 'ciao',
]);

const CONVERSATIONAL_TOKENS = new Set([
  ...GREETING_TOKENS,
  'good', 'day', 'night', 'morning',
  'how', 'are', 'r', 'u', 'you', 'i', 'us', 'we', 'your', 'my',
  'doing', 'going', 'been', 'fine', 'okay', 'ok', 'today', 'feeling', 'whats', 'up', 'new', 'now',
  'thank', 'thanks', 'thx', 'ta', 'cheers', 'appreciated', 'welcome', 'pleasure', 'time', 'np', 'much',
  'bye', 'goodbye', 'later', 'care', 'take', 'see', 'cya',
  'yes', 'yep', 'yeah', 'yup', 'sure', 'no', 'problem', 'cool', 'nice', 'great', 'awesome', 'perfect',
  'got', 'it', 'understood', 'right', 'alright', 'alrighty', 'word', 'hm', 'hmm', 'huh', 'uh', 'eh',
  'who', 'what', 'can', 'do', 'introduce', 'yourself', 'ask', 'about',
  'there', 'everyone', 'folks', 'team', 'all', 'please', 'really', 'just', 'too', 'so', 'well', 'again',
]);

const GREETINGS = [/\bgood\s+(?:morning|afternoon|evening)\b/];
const WELLBEING = [
  /\bhow\s+(?:are|r)\s+(?:you|u)\b/,
  /\bhow\s+(?:are|r)\s+you\s+doing\b/,
  /\bhow\s+you\s+doing\b/,
  /\bhow'?s\s+(?:it|that|everything|your\s+day)\s+going\b/,
  /\bhow\s+(?:is|are)\s+it\s+going\b/,
  /\bwhat'?s\s+up\b/,
  /\bwhats\s+new\b/,
  /\bhow\s+have\s+you\s+been\b/,
  /\bhow\s+did\s+your\s+day\b/,
];
const IDENTITY = [
  /\bwho\s+(?:are|r)\s+(?:you|u)\b/,
  /\bwhat\s+are\s+you\b/,
  /\bwhat\s+can\s+you\s+do\b/,
  /\bwhat\s+can\s+i\s+ask\s+you\b/,
  /\bwhat\s+do\s+you\s+do\b/,
  /\bintroduce\s+yourself\b/,
];
const THANKS = [
  /\b(?:thanks|thank\s+you|thx|ta|cheers|much\s+appreciated|appreciate\s+it)\b/,
  /\b(?:you'?re\s+welcome|my\s+pleasure|any\s+time)\b/,
];
const FAREWELL = [/\b(?:bye|goodbye|good\s+night|see\s+you|see\s+ya|take\s+care|cya)\b/];

const UNCLEAR_PATTERNS = [
  /^(?:why|how|what|when|where|who|which|really|and|then|so|hm+|hmm+|huh|uh)\??$/,
  /^(?:tell me more|more|go on|continue|and so|hm+|hmm+|huh|uh|eh)+$/,
  /^(?:and|so|then|but|ok|okay|what|how|why)\s+(?:about\s+)?(?:it|that|this|them|those|more|else)\??$/,
];

export function classifyIntent(question: string): ChatIntent {
  const text = normalize(question);
  if (!text) return { kind: 'unclear' };
  if (UNCLEAR_PATTERNS.some((re) => re.test(text))) return { kind: 'unclear' };

  const tokens = text.split(' ').filter((t) => t.length > 0);
  if (!tokens.length) return { kind: 'unclear' };

  if (tokens.every((t) => CONVERSATIONAL_TOKENS.has(t))) {
    if (WELLBEING.some((re) => re.test(text))) return { kind: 'conversational', smallTalk: 'wellbeing' };
    if (IDENTITY.some((re) => re.test(text))) return { kind: 'conversational', smallTalk: 'identity' };
    if (THANKS.some((re) => re.test(text))) return { kind: 'conversational', smallTalk: 'thanks' };
    if (FAREWELL.some((re) => re.test(text))) return { kind: 'conversational', smallTalk: 'farewell' };
    if (GREETINGS.some((re) => re.test(text)) || tokens.some((t) => GREETING_TOKENS.has(t))) {
      return { kind: 'conversational', smallTalk: 'greeting' };
    }
    return { kind: 'conversational', smallTalk: 'affirmation' };
  }

  const opening = tokens[0];
  return { kind: 'knowledge', greeting: opening !== undefined && GREETING_TOKENS.has(opening) ? 'greeting' : null };
}

const SMALL_TALK_REPLIES: Record<SmallTalkKind, readonly string[]> = {
  greeting: [
    'Hello! How can I assist you today?',
    'Hello! What can I help you find today?',
    'Hi there! How can I help you today?',
    'Hello! Feel free to ask me anything about your documents.',
  ],
  wellbeing: [
    "I'm doing well, thank you! How can I help you today?",
    "I'm doing well, thanks for asking! What can I help you with?",
    'Doing well, thanks! What would you like to know?',
  ],
  thanks: [
    "You're welcome! Let me know if you need anything else.",
    "You're welcome! Feel free to ask if you need anything else.",
  ],
  farewell: [
    'Goodbye! Feel free to come back with any questions about your documents.',
    'Goodbye! Come back any time if you need something.',
  ],
  affirmation: ['Great! What would you like to know?', 'Sure! What can I help you find?'],
  identity: [
    "I'm your AI assistant. I can help answer questions using the information available in the provided knowledge sources.",
    "I'm the SourceIQ assistant. I answer questions strictly from the information available in the provided knowledge sources.",
  ],
};

function pickReply(kind: SmallTalkKind, seed: string): string {
  const options = SMALL_TALK_REPLIES[kind];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return options[hash % options.length]!;
}

export const CLARIFY_REPLY =
  "I'm not sure what you're asking about - could you rephrase your question? " +
  'I answer using the information available in the knowledge sources.';

export { FALLBACK_REPLY };

function isTechnicalFallback(answer: string): boolean {
  const text = answer.trim();
  if (!text) return true;
  if (text === FALLBACK_REPLY) return true;
  if (text.length > 400) return false;
  const lower = text.toLowerCase();
  return (
    lower.includes('could not find') ||
    lower.includes('provided context') ||
    lower.includes('context passages') ||
    lower.includes('no matching passages') ||
    lower.includes('indexed sources') ||
    lower.includes('knowledge sources') ||
    lower.includes('insufficient information') ||
    lower.includes('not enough information') ||
    lower.includes('no relevant information')
  );
}

function withGreeting(answer: string, greeting: SmallTalkKind | null, seed: string): string {
  if (!greeting) return answer;
  return `${pickReply(greeting, seed)}\n\n${answer}`;
}

export interface RetrievedContext {
  chunks: ScoredChunk[];
  queryEmbedding: number[];
  question: string;
}

export async function retrieveContext(store: Store, options: RetrieveOptions): Promise<RetrievedContext> {
  const limit = options.limit ?? env.VECTOR_LIMIT;
  const queryEmbedding = await embedQuery(options.question);

  const chunks = await store.vectorSearch({
    userId: options.userId,
    queryEmbedding,
    limit,
    numCandidates: Math.max(env.VECTOR_NUM_CANDIDATES, limit * 10),
    ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
    ...(options.minScore !== undefined ? { minScore: options.minScore } : {}),
  });

  return { chunks, queryEmbedding, question: options.question };
}

/** Truncate long passages so a handful of chunks cannot blow the context window. */
function excerpt(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars).trimEnd()}…`;
}

/**
 * Excerpt centred on the first question term found in the text, so the snippet
 * shown beside a citation actually contains the evidence it is cited for.
 */
function focusedExcerpt(text: string, maxChars: number, focus: string[]): string {
  if (text.length <= maxChars || !focus.length) return excerpt(text, maxChars);
  const lower = text.toLowerCase();
  let hit = -1;
  for (const term of focus) {
    const i = lower.indexOf(term);
    if (i >= 0) {
      hit = i;
      break;
    }
  }
  if (hit < 0) return excerpt(text, maxChars);
  const start = Math.max(0, Math.min(hit - Math.floor(maxChars / 3), text.length - maxChars));
  const end = Math.min(text.length, start + maxChars);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

const MAX_CONTEXT_CHARS_PER_CHUNK = 1600;

export function buildPrompt(question: string, chunks: ScoredChunk[]): { prompt: string; contextLabels: string[] } {
  if (!chunks.length) {
    return {
      prompt:
        `Question: ${question}\n\nContext:\n(no matching passages were found in the indexed documents)`,
      contextLabels: [],
    };
  }

  const blocks = chunks.map((scored, i) => {
    const label = String(i + 1);
    const header: string[] = [label];
    const { documentTitle, page } = citationMeta(scored.chunk);
    header.push(`source: ${documentTitle}`);
    if (page) header.push(`page: ${page}`);
    header.push(`chunk: ${scored.chunk.ordinal + 1}`);
    header.push(`relevance: ${scored.score.toFixed(4)}`);
    return `[${header.join(' | ')}]\n${excerpt(scored.chunk.text, MAX_CONTEXT_CHARS_PER_CHUNK)}`;
  });

  const prompt =
    `Context:\n${blocks.join('\n\n')}\n\nQuestion: ${question}\n\n` +
    'Answer every part of the question using only the context above, citing each claim with [n]. ' +
    'If a part is not covered by the context, say the retrieved passages do not cover it - never claim it is absent from the document itself.';
  return { prompt, contextLabels: blocks.map((_, i) => String(i + 1)) };
}

// Titles are carried on the chunk only through the document; the routes pass a
// resolver so this module stays storage-agnostic.
let documentTitleResolver: ((documentId: string) => string | null) | null = null;

export function setDocumentTitleResolver(fn: ((documentId: string) => string | null) | null): void {
  documentTitleResolver = fn;
}

function citationMeta(chunk: ChunkRecord): { documentTitle: string; page: number | null; pageUrl: string | null } {
  const title = documentTitleResolver?.(chunk.documentId) ?? 'Untitled document';
  return { documentTitle: title, page: chunk.page, pageUrl: chunk.pageUrl ?? null };
}

export function buildCitations(chunks: ScoredChunk[], maxChars = 320, focus: string[] = []): Citation[] {
  return chunks.map(({ chunk, score }) => {
    const { documentTitle, page, pageUrl } = citationMeta(chunk);
    return {
      chunkId: chunk.id,
      documentId: chunk.documentId,
      documentTitle,
      ordinal: chunk.ordinal,
      page,
      ...(pageUrl ? { pageUrl } : {}),
      score: Number(score.toFixed(6)),
      snippet: focusedExcerpt(chunk.text, maxChars, focus),
    };
  });
}

/**
 * Keep only the passages the answer actually referenced, in retrieval order.
 *
 * A passage the model never cited is not evidence for the answer, so it is
 * dropped rather than shown as a "source considered": attaching a citation to a
 * claim would imply support that may not exist. When the model cites nothing,
 * the answer made no source-backed claim and no citation is returned.
 *
 * Models differ in the bracket they emit (`[1]`, `［1］`, `【1】`), so all
 * three are recognised here; `buildPrompt` only ever numbers real passages, so
 * an out-of-range number is simply ignored.
 */
export function alignCitationsToAnswer(answer: string, citations: Citation[]): Citation[] {
  const referenced = new Set<string>();
  for (const m of answer.matchAll(/[\[［【]\s*(\d{1,2})(?:\s*†[^\]］】]*)?\s*[\]］】]/g)) {
    const citation = citations[Number(m[1]) - 1];
    if (citation) referenced.add(citation.chunkId);
  }
  return citations.filter((c) => referenced.has(c.chunkId));
}

export interface PipelineMeta {
  /** Legacy CRAG label (CORRECT / AMBIGUOUS / INCORRECT) for existing UI. */
  retrievalQuality: string | null;
  /** New evidence grade (SUFFICIENT / PARTIAL / WEAK / NONE). */
  retrievalGrade: EvidenceGrade | null;
  retryCount: number;
  selfRagDecisions: string[];
  cragActions: string[];
  retrievedChunks: ScoredChunk[];
  /** Fused + reranked candidates (capped) for auditability. */
  candidates: RetrievalCandidate[];
  selectedContextChunkIds: string[];
  faithfulnessScore: number | null;
  answerRelevancyScore: number | null;
  contextPrecision: number | null;
  hallucinationFindings: string[];
  claims: ClaimVerdict[];
  processingTimeMs: number;
  answerStatus: AnswerStatus;
  abstentionReason: string | null;
  /** Whether retrieval evidence was sufficient (false on any abstention). */
  retrievalSufficient: boolean | null;
  citationValidation: CitationValidation | null;
  promptVersion: string;
  tokenUsage: LlmUsage | null;
  tokenUsageSource: 'provider' | 'estimated' | null;
}

export interface AnswerResult {
  answer: string;
  citations: Citation[];
  retrievedCount: number;
  usedProvider: string;
  usedModel: string;
  /** Internal metadata for evaluation; stripped before sending to clients. */
  meta?: PipelineMeta;
}

/** Answer that needs neither retrieval nor a model call. */
function directResult(answer: string, provider: LlmProvider): AnswerResult {
  return {
    answer,
    citations: [],
    retrievedCount: 0,
    usedProvider: provider.name,
    usedModel: provider.model,
  };
}

function tokenizeSimple(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

export function rewriteQuery(question: string, chunks: ScoredChunk[]): string {
  const qTokens = new Set(tokenizeSimple(question));
  const freq = new Map<string, number>();
  for (const c of chunks.slice(0, 3)) {
    for (const t of tokenizeSimple(c.chunk.text)) {
      if (!qTokens.has(t)) freq.set(t, (freq.get(t) ?? 0) + 1);
    }
  }
  const extra = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([t]) => t);
  // Keep numbered references ("Eighth Amendment" -> VIII) so the rewritten
  // query can match the provision heading instead of only its index entry.
  const romans = referencedOrdinals(question);
  const base = extra.length ? `${question} ${extra.join(' ')}` : question;
  return romans.length ? `${base} ${romans.join(' ')}` : base;
}

/** Lexical variant of the question with roman numerals for numbered references. */
function lexicalQueryFor(question: string): string {
  const romans = referencedOrdinals(question);
  return romans.length ? `${question} ${romans.join(' ')}` : question;
}

function asRanked(chunks: ScoredChunk[], question: string): RankedChunk[] {
  return chunks
    .map((c) => ({
      ...c,
      denseScore: c.score,
      lexicalScore: null,
      fusedScore: c.score,
      rerankScore: c.score,
      contentKind: c.chunk.contentKind ?? classifyContent(c.chunk.text),
    }))
    .sort((a, b) => b.rerankScore - a.rerankScore);
}

function legacyQuality(grade: EvidenceGrade): 'CORRECT' | 'AMBIGUOUS' | 'INCORRECT' {
  if (grade === 'SUFFICIENT') return 'CORRECT';
  if (grade === 'PARTIAL') return 'AMBIGUOUS';
  return 'INCORRECT';
}

/**
 * CRAG grading. Kept for compatibility: it maps the evidence-based assessment
 * onto the original three labels (never CORRECT for empty retrieval).
 */
export function gradeRetrieval(chunks: ScoredChunk[], question: string): 'CORRECT' | 'AMBIGUOUS' | 'INCORRECT' {
  const cfg = getRagConfig();
  if (!cfg.cragEnabled) return chunks.length ? 'CORRECT' : 'INCORRECT';
  const assessment = assessEvidence(asRanked(chunks, question), question, {
    correct: cfg.correctThreshold,
    ambiguous: cfg.ambiguousThreshold,
  });
  return legacyQuality(assessment.grade);
}

function mergeRanked(target: Map<string, RankedChunk>, incoming: RankedChunk[]): void {
  for (const item of incoming) {
    const existing = target.get(item.chunk.id);
    if (!existing || item.rerankScore > existing.rerankScore) target.set(item.chunk.id, item);
  }
}

function sortedRanked(map: Map<string, RankedChunk>): RankedChunk[] {
  return [...map.values()].sort((a, b) => b.rerankScore - a.rerankScore);
}

function toCandidate(ranked: RankedChunk): RetrievalCandidate {
  return {
    chunkId: ranked.chunk.id,
    documentId: ranked.chunk.documentId,
    ordinal: ranked.chunk.ordinal,
    page: ranked.chunk.page,
    denseScore: ranked.denseScore === null ? null : Number(ranked.denseScore.toFixed(4)),
    lexicalScore: ranked.lexicalScore === null ? null : Number(ranked.lexicalScore.toFixed(4)),
    fusedScore: Number(ranked.fusedScore.toFixed(6)),
    rerankScore: Number(ranked.rerankScore.toFixed(6)),
    contentKind: ranked.contentKind,
  };
}

/**
 * Hooks for genuine token-by-token generation. When `onDelta` is supplied,
 * answer generation consumes `provider.stream()` and forwards cleaned text as
 * soon as the provider yields it, instead of waiting for a full completion.
 */
export interface StreamHooks {
  onDelta: (text: string) => void;
  signal?: AbortSignal;
}

export async function runRagPipeline(
  store: Store,
  options: RetrieveOptions,
  provider: LlmProvider = getLlmProvider(),
  streamHooks?: StreamHooks,
): Promise<{ result: AnswerResult; meta: PipelineMeta }> {
  const started = Date.now();
  const cfg = getRagConfig();
  const intent = classifyIntent(options.question);

  const meta: PipelineMeta = {
    retrievalQuality: null,
    retrievalGrade: null,
    retryCount: 0,
    selfRagDecisions: [],
    cragActions: [],
    retrievedChunks: [],
    candidates: [],
    selectedContextChunkIds: [],
    faithfulnessScore: null,
    answerRelevancyScore: null,
    contextPrecision: null,
    hallucinationFindings: [],
    claims: [],
    processingTimeMs: 0,
    answerStatus: 'answered',
    abstentionReason: null,
    retrievalSufficient: null,
    citationValidation: null,
    promptVersion: PROMPT_VERSION,
    tokenUsage: null,
    tokenUsageSource: null,
  };

  const finish = (result: AnswerResult): { result: AnswerResult; meta: PipelineMeta } => {
    meta.processingTimeMs = Date.now() - started;
    result.meta = meta;
    return { result, meta };
  };

  /** Emit fixed (non-LLM) replies as one frame - never fake word-by-word streaming. */
  const emitDirect = (answer: string): string => {
    if (streamHooks && !streamHooks.signal?.aborted) streamHooks.onDelta(answer);
    return answer;
  };

  // Conversational / unclear: no retrieval.
  if (intent.kind === 'conversational') {
    const result = directResult(emitDirect(pickReply(intent.smallTalk, options.question)), provider);
    meta.answerStatus = 'answered';
    return finish(result);
  }
  if (intent.kind === 'unclear') {
    const result = directResult(emitDirect(CLARIFY_REPLY), provider);
    meta.answerStatus = 'answered';
    return finish(result);
  }

  const selfRagEnabled = cfg.selfRagEnabled;
  if (selfRagEnabled) meta.selfRagDecisions.push('retrieval-necessary:true');

  const maxRetries = selfRagEnabled || cfg.cragEnabled ? cfg.maxRetries : 0;
  const limit = Math.min(options.limit ?? env.VECTOR_LIMIT, 20);
  const pool = new Map<string, RankedChunk>();
  let attempt = 0;
  let correctiveRetrievals = 0;
  let partialCorrected = false;
  let currentQuestion = options.question;
  let assessment = assessEvidence([], options.question, {
    correct: cfg.correctThreshold,
    ambiguous: cfg.ambiguousThreshold,
  });

  /**
   * Abstention path: distinguish "the document has evidence we failed to
   * retrieve" from "the selected documents probably do not contain it" using a
   * lexical probe. The answer itself stays the friendly refusal either way.
   */
  const abstain = async (statusHint: AnswerStatus): Promise<{ result: AnswerResult; meta: PipelineMeta }> => {
    let probeCoverage = 0;
    let probeHits = 0;
    try {
      const terms = keyTerms(options.question);
      const probe = await store.lexicalSearch({
        userId: options.userId,
        query: `${terms.join(' ')} ${referencedOrdinals(options.question).join(' ')}`.trim() || options.question,
        limit: 5,
        ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
      });
      probeHits = probe.length;
      if (probe.length) {
        const wanted = new Set(terms);
        const found = new Set(probe.flatMap((p) => tokenize(p.chunk.text)));
        const hits = [...wanted].filter((t) => found.has(t)).length;
        probeCoverage = wanted.size ? hits / wanted.size : 0;
      }
    } catch {
      // A probe failure must never surface as a chat failure.
    }
    const evidenceExists = probeHits > 0 && probeCoverage >= 0.5;
    meta.answerStatus = evidenceExists ? 'retrieval_failed' : statusHint;
    meta.abstentionReason = evidenceExists ? 'retrieval_failure' : 'no_evidence_in_selected_documents';
    meta.retrievalSufficient = false;
    // A refusal is not perfect faithfulness - it has no verified claims at all.
    meta.faithfulnessScore = null;
    meta.answerRelevancyScore = null;
    meta.contextPrecision = null;
    meta.retrievedChunks = [];
    meta.selectedContextChunkIds = [];
    const result = directResult(
      emitDirect(withGreeting(FALLBACK_REPLY, intent.greeting, options.question)),
      provider,
    );
    return finish(result);
  };

  // ---- Phase A: retrieval with CRAG correction -----------------------------
  while (true) {
    const ranked = cfg.hybridEnabled
      ? (await hybridRetrieve(store, {
          userId: options.userId,
          question: currentQuestion,
          lexicalQuery: lexicalQueryFor(currentQuestion),
          ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
          candidateLimit: env.RAG_CANDIDATE_LIMIT,
          ...(options.minScore !== undefined ? { minScore: options.minScore } : {}),
          rerank: cfg.rerankEnabled,
        })).ranked
      : asRanked(
          (
            await store.vectorSearch({
              userId: options.userId,
              queryEmbedding: await embedQuery(currentQuestion),
              limit: env.RAG_CANDIDATE_LIMIT,
              numCandidates: Math.max(env.VECTOR_NUM_CANDIDATES, env.RAG_CANDIDATE_LIMIT * 10),
              ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
              ...(options.minScore !== undefined ? { minScore: options.minScore } : {}),
            })
          ),
          options.question,
        );
    mergeRanked(pool, ranked);
    const merged = sortedRanked(pool);
    assessment = assessEvidence(merged, options.question, {
      correct: cfg.correctThreshold,
      ambiguous: cfg.ambiguousThreshold,
    });
    meta.retrievalGrade = assessment.grade;
    meta.retrievalQuality = legacyQuality(assessment.grade);

    if (!cfg.cragEnabled || assessment.grade === 'SUFFICIENT') break;

    if (assessment.grade === 'PARTIAL') {
      // One extra retrieval to widen partial evidence; never a loop.
      meta.cragActions.push('PARTIAL');
      if (!partialCorrected && attempt < maxRetries) {
        partialCorrected = true;
        meta.cragActions.push('additional-retrieval');
        currentQuestion = rewriteQuery(options.question, merged);
        attempt += 1;
        correctiveRetrievals += 1;
        meta.retryCount = attempt;
        continue;
      }
      break;
    }

    // WEAK or NONE
    meta.cragActions.push(assessment.grade);
    if (attempt >= maxRetries) {
      if (selfRagEnabled) meta.selfRagDecisions.push('abstain:no-evidence');
      return abstain('abstained');
    }
    meta.cragActions.push('rewrite-query');
    currentQuestion = rewriteQuery(options.question, merged);
    attempt += 1;
    correctiveRetrievals += 1;
    meta.retryCount = attempt;
  }
  if (selfRagEnabled) {
    meta.selfRagDecisions.push(`evidence:${(meta.retrievalGrade ?? 'none').toLowerCase()}:${assessment.coverage.toFixed(2)}`);
    if (correctiveRetrievals > 0) meta.selfRagDecisions.push(`corrective-retrievals:${correctiveRetrievals}`);
  }

  // ---- Phase B: context construction ---------------------------------------
  const ranked = sortedRanked(pool);
  const context = buildContext(ranked, {
    maxChunks: limit,
    maxChars: env.RAG_MAX_CONTEXT_CHARS,
    expandNeighbours: true,
    preferredOrdinals: referencedOrdinals(options.question),
    ordinalInstrument: referencedInstrument(options.question),
  });
  if (!context.selected.length) {
    if (selfRagEnabled) meta.selfRagDecisions.push('abstain:no-context');
    return abstain('abstained');
  }

  meta.retrievedChunks = context.selected;
  meta.candidates = ranked.slice(0, 20).map(toCandidate);
  meta.selectedContextChunkIds = context.selected.map((c) => c.chunk.id);
  meta.retrievalSufficient = assessment.grade === 'SUFFICIENT';
  const citations = buildCitations(context.selected, 320, focusWords(options.question));

  // ---- Phase C: generation + reflection -----------------------------------
  const { prompt } = buildPrompt(options.question, context.selected);
  let correctiveNote = '';
  let generationAttempt = 0;
  // Streamed text cannot be taken back, so never re-stream a second generation;
  // retrieval-level CRAG corrections above already ran before generation began.
  const generationBudget = streamHooks ? 0 : Math.max(0, maxRetries - attempt);
  let raw = '';
  let answerText = '';
  let verification = verifyClaims('', context.selected);
  let citationCheck = validateCitations('', context.selected);
  let coverage = 0;

  while (true) {
    const fullPrompt = correctiveNote ? `${prompt}\n\n${correctiveNote}` : prompt;
    if (streamHooks) {
      const request = {
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user' as const, content: fullPrompt }],
        signal: streamHooks.signal,
      };
      const formatter = new CleanResponseFormatter();
      if (intent.greeting) {
        streamHooks.onDelta(`${pickReply(intent.greeting, options.question)}\n\n`);
      }
      for await (const delta of provider.stream(request)) {
        if (streamHooks.signal?.aborted) throw new Error('Request aborted.');
        if (!delta) continue;
        raw += delta;
        const visible = formatter.push(delta);
        if (visible) streamHooks.onDelta(visible);
      }
      const tail = formatter.flush();
      if (tail && !streamHooks.signal?.aborted) streamHooks.onDelta(tail);
      if (!raw.trim()) {
        throw new Error(`${provider.name} returned an empty completion.`);
      }
      meta.tokenUsage = null;
      meta.tokenUsageSource = 'estimated';
    } else {
      const completion = provider.completeDetailed
        ? await provider.completeDetailed({ system: SYSTEM_PROMPT, messages: [{ role: 'user', content: fullPrompt }] })
        : { text: await provider.complete({ system: SYSTEM_PROMPT, messages: [{ role: 'user', content: fullPrompt }] }), usage: null };
      if (completion.usage) {
        meta.tokenUsage = completion.usage;
        meta.tokenUsageSource = 'provider';
      } else {
        meta.tokenUsage = null;
        meta.tokenUsageSource = 'estimated';
      }
      raw = completion.text;
    }
    answerText = isTechnicalFallback(raw) ? FALLBACK_REPLY : raw;
    verification = verifyClaims(answerText, context.selected);
    coverage = questionCoverage(options.question, answerText);

    const isFallback = answerText === FALLBACK_REPLY;
    const unsupported = verification.unsupported + verification.contradicted;
    const hasMarkers = /[\[［【]\s*\d{1,2}(?:\s*†[^\]］】]*)?\s*[\]］】]/.test(raw);
    citationCheck = validateCitations(raw, context.selected);
    const citationProblem =
      !isFallback && hasMarkers && citationCheck.precision !== null && citationCheck.precision < 1;
    const needsRetry =
      generationAttempt < generationBudget &&
      generationAttempt < 1 &&
      (unsupported > 0 ||
        coverage < 0.5 ||
        !hasMarkers ||
        citationProblem ||
        (isFallback && assessment.grade === 'SUFFICIENT'));
    if (!needsRetry) break;

    const missing = keyTerms(options.question).filter((t) => !new Set(tokenize(answerText)).has(t));
    correctiveNote = [
      'Correction required for the answer above:',
      unsupported > 0
        ? '- Remove or correct every statement the context does not support.'
        : '- Address every part of the question.',
      !hasMarkers ? '- Attach the supporting passage number to each claim, e.g. [1].' : '',
      citationProblem
        ? '- Some passage numbers do not contain the statements they are attached to. Attach each claim to the passage that contains it, or drop the claim.'
        : '',
      missing.length ? `- The answer does not mention: ${missing.slice(0, 6).join(', ')}.` : '',
      '- Use only the context passages; cite each claim with [n]. Do not mention this correction.',
    ]
      .filter(Boolean)
      .join('\n');
    generationAttempt += 1;
    attempt += 1;
    meta.retryCount = attempt;
    if (selfRagEnabled) {
      meta.selfRagDecisions.push(
        isFallback
          ? 'retry:ungrounded'
          : unsupported > 0
            ? 'retry:unfaithful'
            : citationProblem
              ? 'retry:citation-mismatch'
              : !hasMarkers
                ? 'retry:uncited'
                : 'retry:incomplete',
      );
    }
  }

  // ---- Phase D: citations, status, metadata --------------------------------
  const aligned = alignCitationsToAnswer(raw, citations).filter((c) =>
    citationCheck.preferredChunkIds.includes(c.chunkId),
  );
  const finalCitations = aligned.sort((a, b) => b.score - a.score);
  const isFallback = answerText === FALLBACK_REPLY;

  meta.citationValidation = {
    emitted: citationCheck.emitted,
    validated: citationCheck.validated,
    invalid: citationCheck.invalid,
    precision: citationCheck.precision,
    coverage: citationCheck.coverage,
  };
  meta.claims = verification.claims;
  meta.hallucinationFindings = verification.claims
    .filter((c) => c.label === 'unsupported' || c.label === 'contradicted')
    .map((c) => c.claim);
  meta.faithfulnessScore = verification.score;
  meta.answerStatus = classifyAnswerStatus({
    answer: answerText,
    isFallback,
    validatedCitations: citationCheck.validated,
    verificationScore: verification.score,
  });

  if (isFallback) {
    // The model declined after retrieval: classify the abstention honestly.
    let probeCoverage = 0;
    let probeHits = 0;
    try {
      const terms = keyTerms(options.question);
      const probe = await store.lexicalSearch({
        userId: options.userId,
        query: `${terms.join(' ')} ${referencedOrdinals(options.question).join(' ')}`.trim() || options.question,
        limit: 5,
        ...(options.documentIds?.length ? { documentIds: options.documentIds } : {}),
      });
      probeHits = probe.length;
      if (probe.length) {
        const wanted = new Set(terms);
        const found = new Set(probe.flatMap((p) => tokenize(p.chunk.text)));
        probeCoverage = wanted.size ? [...wanted].filter((t) => found.has(t)).length / wanted.size : 0;
      }
    } catch {
      // ignore probe failures
    }
    const evidenceExists = probeHits > 0 && probeCoverage >= 0.5;
    meta.answerStatus = evidenceExists ? 'retrieval_failed' : 'abstained';
    meta.abstentionReason = evidenceExists ? 'retrieval_failure' : 'no_evidence_in_selected_documents';
    meta.faithfulnessScore = null;
    meta.claims = [];
    meta.hallucinationFindings = [];
  }

  if (selfRagEnabled) {
    if (verification.score !== null) meta.selfRagDecisions.push(`faithfulness:${verification.score.toFixed(2)}`);
    meta.selfRagDecisions.push(`coverage:${coverage.toFixed(2)}`);
    meta.selfRagDecisions.push(meta.answerStatus === 'answered' ? 'accept' : `status:${meta.answerStatus}`);
  }

  const finalAnswer = withGreeting(applyCleanResponseFormatting(answerText), intent.greeting, options.question);
  const result: AnswerResult = {
    answer: finalAnswer,
    citations: isFallback ? [] : finalCitations,
    retrievedCount: context.selected.length,
    usedProvider: provider.name,
    usedModel: provider.model,
  };
  return finish(result);
}

export async function answerQuestion(
  store: Store,
  options: RetrieveOptions,
  provider: LlmProvider = getLlmProvider(),
): Promise<AnswerResult> {
  const { result } = await runRagPipeline(store, options, provider);
  return result;
}

export type StreamEvent = { type: 'citations' | 'delta' | 'done'; payload: unknown };

/** Minimal async queue bridging pipeline callbacks to an async generator. */
class StreamEventQueue {
  #items: StreamEvent[] = [];
  #waiters: Array<(result: IteratorResult<StreamEvent>) => void> = [];
  #done = false;
  #error: unknown = null;

  push(event: StreamEvent): void {
    const waiter = this.#waiters.shift();
    if (waiter) waiter({ value: event, done: false });
    else this.#items.push(event);
  }

  finish(error?: unknown): void {
    this.#done = true;
    this.#error = error;
    while (this.#waiters.length) {
      this.#waiters.shift()?.({ value: undefined as unknown as StreamEvent, done: true });
    }
  }

  next(): Promise<IteratorResult<StreamEvent>> {
    if (this.#items.length) return Promise.resolve({ value: this.#items.shift()!, done: false });
    if (this.#done) {
      return this.#error
        ? Promise.reject(this.#error)
        : Promise.resolve({ value: undefined as unknown as StreamEvent, done: true });
    }
    return new Promise((resolve, reject) => {
      this.#waiters.push((r) => (this.#error ? reject(this.#error) : resolve(r)));
    });
  }
}

/**
 * Genuine token-streaming wrapper around the RAG pipeline. Deltas are emitted
 * by `provider.stream()` as the LLM generates them; citations are aligned to
 * the finished answer before the `done` event.
 */
export async function* streamAnswer(
  store: Store,
  options: RetrieveOptions,
  provider: LlmProvider = getLlmProvider(),
  hooks: { signal?: AbortSignal } = {},
): AsyncGenerator<StreamEvent> {
  const queue = new StreamEventQueue();
  void runRagPipeline(store, options, provider, {
    signal: hooks.signal,
    onDelta: (text) => queue.push({ type: 'delta', payload: { text } }),
  }).then(
    ({ result }) => {
      queue.push({
        type: 'citations',
        payload: { citations: result.citations, retrievedCount: result.retrievedCount },
      });
      queue.push({
        type: 'done',
        payload: { citations: result.citations, answerLength: result.answer.length },
      });
      queue.finish();
    },
    (err) => queue.finish(err),
  );

  for (;;) {
    const next = await queue.next();
    if (next.done) return;
    yield next.value;
  }
}
