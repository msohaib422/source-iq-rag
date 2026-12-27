/**
 * Shared domain types.
 *
 * These describe the data as the rest of the application sees it, decoupled
 * from both Mongoose documents and the in-memory representation.
 */

export type UserRole = 'user' | 'admin';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
}

export type DocumentStatus = 'pending' | 'processing' | 'ready' | 'failed';

/**
 * Persisted state of a website crawl (Firecrawl Crawl API) stored on the
 * owning Document so the job survives process restarts: every poll
 * (`POST /api/websites/:id/advance`) reads it, does a bounded slice of work
 * and writes the cursor back - no background loops, no held requests.
 */
export interface WebsiteCrawlState {
  /** Firecrawl crawl job id. */
  jobId: string;
  /** Firecrawl job status: `failed`/`cancelled` are terminal on their side. */
  status: 'scraping' | 'completed' | 'failed' | 'cancelled';
  /** Our pipeline phase: `indexing` runs once the Firecrawl job is completed. */
  phase: 'scraping' | 'indexing' | 'completed' | 'failed';
  /** Pages Firecrawl has crawled so far (progress display). */
  crawled: number;
  /** Pages Firecrawl reports in total (null until known). */
  discovered: number | null;
  /** Pages chunked + embedded + stored by us so far (derived from chunk refs). */
  indexed: number;
  /**
   * Cursor for the next page of crawl results.
   *
   * `null` means "no further pages", except while `page1Pending` is true: the
   * first results page always arrives with the status poll, so it is consumed
   * inline when the job completes and only then replaced by a cursor.
   */
  nextCursor: string | null;
  /** True until the first (status-response) results page has been fully indexed. */
  page1Pending: boolean;
  /** Firecrawl-reported failure detail (job-level or summary of failed pages). */
  failedDetail: string | null;
  /** Last transient API error seen; the next poll retries automatically. */
  lastError: string | null;
  startedAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

export type PdfStorageBackend = 'local' | 'cloudinary';

export interface DocumentRecord {
  id: string;
  userId: string;
  title: string;
  originalName: string;
  /** Absolute path of a legacy/local PDF; null for Cloudinary and website documents. */
  storagePath: string | null;
  /** Backend holding the original PDF (absent on legacy rows; inferred when needed). */
  storageBackend?: PdfStorageBackend;
  /** Cloudinary public ID of the original PDF (raw assets include the .pdf extension). */
  cloudinaryPublicId?: string | null;
  /** Cloudinary resource type (raw for original PDFs). */
  cloudinaryResourceType?: string | null;
  /** Cloudinary delivery type (authenticated for original PDFs). */
  cloudinaryDeliveryType?: string | null;
  /** Format of the stored Cloudinary asset (pdf). */
  cloudinaryFormat?: string | null;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  charCount: number;
  chunkCount: number;
  status: DocumentStatus;
  error: string | null;
  /** 'pdf' for uploaded files, 'website' for Firecrawl crawls (optional for legacy rows). */
  sourceType?: 'pdf' | 'website';
  /** Submitted seed URL for website crawls. */
  websiteUrl?: string | null;
  /** Crawl job state; only present on website documents. */
  crawl?: WebsiteCrawlState | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChunkRecord {
  id: string;
  documentId: string;
  userId: string;
  ordinal: number;
  text: string;
  /** Always EMBEDDING_DIMENSIONS numbers (384 for bge-small-en-v1.5). */
  embedding: number[];
  page: number | null;
  charStart: number | null;
  charEnd: number | null;
  /** True when a human edited the text (so the UI can flag it). */
  edited: boolean;
  /** Structural role of the chunk text (primary provision, index, TOC, ...). */
  contentKind?: ContentKind;
  /** 'pdf' for uploaded files, 'website' for crawled pages (optional for legacy rows). */
  sourceType?: 'pdf' | 'website';
  /** The crawled page this chunk came from (website chunks only). */
  pageUrl?: string | null;
  /** Page title reported by Firecrawl (website chunks only). */
  pageTitle?: string | null;
  /** Seed URL of the crawl this page belongs to (website chunks only). */
  websiteUrl?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Structural role of a chunk: primary provisions vs. support material.
 * Analytical indexes and tables of contents are useful for discovery but must
 * not outrank the provision they point at.
 */
export type ContentKind = 'primary' | 'index' | 'toc' | 'frontmatter' | 'other';

/** One fused/reranked candidate, persisted with the evaluation for auditability. */
export interface RetrievalCandidate {
  chunkId: string;
  documentId: string;
  ordinal: number;
  page: number | null;
  denseScore: number | null;
  lexicalScore: number | null;
  fusedScore: number;
  rerankScore: number;
  contentKind: ContentKind;
}

/** Per-query citation checks: every emitted marker is verified against its chunk. */
export interface CitationValidation {
  emitted: number;
  validated: number;
  invalid: { chunkId: string; reason: string }[];
  /** validated / emitted (null when nothing was emitted). */
  precision: number | null;
  /** Answer sentences carrying at least one validated citation / factual sentences. */
  coverage: number | null;
}

/**
 * Outcome of one chat request, so a fallback is never counted as a success:
 *  - answered            - grounded answer with validated citations
 *  - partially_supported - answer produced but some claims are unsupported
 *  - abstained           - the pipeline declined to answer
 *  - retrieval_failed    - abstained although the document does contain evidence
 *  - generation_failed   - no usable answer was produced
 */
export type AnswerStatus =
  | 'answered'
  | 'partially_supported'
  | 'abstained'
  | 'retrieval_failed'
  | 'generation_failed';


/**
 * Lifecycle of a Queries Management record.
 *
 *  - `pending` - recorded by the RAG pipeline, still awaiting admin review.
 *  - `indexed` - the admin has marked the query as indexed for tracking
 *    purposes. Nothing is embedded: no document, chunk or vector is created.
 */
export type QueryRecordStatus = 'pending' | 'indexed';

/**
 * A chat question the RAG pipeline could not answer from the indexed chunks.
 *
 * The submitted text is preserved exactly as the user typed it so the admin can
 * see the real question. A record only ever moves between `pending` and
 * `indexed` - it never adds the question to the knowledge base (no document,
 * chunk or embedding is created from Queries Management).
 */
export interface QueryRecord {
  id: string;
  userId: string;
  /** The user's question exactly as submitted (never paraphrased). */
  question: string;
  /**
   * Legacy field from the removed edit workflow. Existing records keep
   * whatever they hold; new records always carry null and nothing writes it.
   */
  editedQuestion: string | null;
  status: QueryRecordStatus;
  createdAt: Date;
  /** Timestamp of the most recent status change; equals createdAt while pending. */
  updatedAt: Date;
}

export interface Citation {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  ordinal: number;
  page: number | null;
  /** Source page URL for website chunks; null for PDF chunks. */
  pageUrl?: string | null;
  score: number;
  snippet: string;
}

export interface ScoredChunk {
  chunk: ChunkRecord;
  score: number;
}

export interface VectorSearchParams {
  userId: string;
  /** Optional restriction to a subset of documents (chat scoped to a selection). */
  documentIds?: string[];
  queryEmbedding: number[];
  limit: number;
  numCandidates: number;
  /** Drop results scoring below this cosine similarity. */
  minScore?: number;
}

/** Lexical (keyword) retrieval request, fused with vector search. */
export interface LexicalSearchParams {
  userId: string;
  query: string;
  limit: number;
  /** Same document-level scoping as vector search. */
  documentIds?: string[];
}

export interface StoreStats {
  users: number;
  documents: number;
  chunks: number;
  vectorSearchBackend: 'atlas' | 'in-memory';
}

// ---------------------------------------------------------------------------
// RAG evaluation
// ---------------------------------------------------------------------------

export type EvaluationMode = 'online' | 'offline';

export interface EvaluationRecord {
  id: string;
  userId: string;
  question: string;
  answer: string;
  retrievedChunkIds: string[];
  retrievedDocumentIds: string[];
  retrievalScores: number[];
  retrievalQuality: string | null;
  faithfulnessScore: number | null;
  answerRelevancyScore: number | null;
  contextPrecision: number | null;
  contextRecall: number | null;
  answerCorrectness: number | null;
  hallucinationFindings: string[];
  retryCount: number;
  selfRagDecisions: string[];
  cragActions: string[];
  processingTimeMs: number | null;
  tokenUsage: number | null;
  estimatedCost: number | null;
  mode: EvaluationMode;
  benchmarkId: string | null;
  createdAt: Date;

  // ---- audit / integrity fields (added with the evaluation rebuild) ----
  /** Documents the question was scoped to (empty = whole knowledge base). */
  documentIds?: string[];
  /** Ground truth, only ever present on offline benchmark records. */
  expectedAnswer?: string | null;
  /** Fused + reranked candidates with both scores, capped for storage. */
  retrievalCandidates?: RetrievalCandidate[];
  /** Chunk ids of the final context sent to the LLM. */
  selectedContextChunkIds?: string[];
  citationValidation?: CitationValidation | null;
  answerStatus?: AnswerStatus | null;
  /** Why the pipeline abstained (retrieval_failure / no_evidence / low_support ...). */
  abstentionReason?: string | null;
  /** True only when sufficient relevant evidence was actually retrieved. */
  retrievalSufficient?: boolean | null;
  // Ground-truth retrieval metrics (offline benchmark only).
  retrievalRecallAtK?: number | null;
  retrievalPrecisionAtK?: number | null;
  mrr?: number | null;
  ndcgAtK?: number | null;
  // Provenance of the numbers above.
  evaluationMethod?: string | null;
  evaluationVersion?: string | null;
  judgeModel?: string | null;
  promptVersion?: string | null;
  tokenUsageSource?: 'provider' | 'estimated' | null;
  providerPromptTokens?: number | null;
  providerCompletionTokens?: number | null;
}

export interface EvaluationStats {
  total: number;
  avgFaithfulness: number | null;
  avgAnswerRelevancy: number | null;
  avgContextPrecision: number | null;
  avgContextRecall: number | null;
  avgAnswerCorrectness: number | null;
  retrievalSuccessRate: number | null;
  hallucinationRate: number | null;
  avgLatencyMs: number | null;
  avgRetryCount: number | null;
  totalTokens: number;
  estimatedCost: number | null;
  // ---- integrity fields ----
  answered?: number;
  abstained?: number;
  retrievalFailed?: number;
  avgCitationPrecision?: number | null;
}

/**
 * Honest, probe-backed state of the vector index that retrieval depends on.
 *
 * Atlas answers `$vectorSearch` against a missing index with zero rows instead
 * of an error, so "no results" is not proof of a healthy search backend - the
 * index must be verified separately.
 */
export interface VectorIndexStatus {
  backend: 'atlas' | 'memory';
  indexName: string | null;
  /** true = verified queryable, false = verified missing/not queryable, null = could not verify. */
  ready: boolean | null;
  detail: string;
  checkedAt: string | null;
}