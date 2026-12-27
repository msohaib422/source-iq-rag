/**
 * Datastore contract.
 *
 * SourceIQ has exactly two implementations:
 *
 *  - `MongoStore`  - production. MongoDB Atlas + Atlas Vector Search ($vectorSearch).
 *  - `MemoryStore` - development / CI. Pure in-process, including a real cosine
 *                    similarity vector index so the full RAG path is exercised
 *                    without any external service.
 *
 * Both are held to the same contract, so routes and services are written once
 * and behave identically under either driver.
 */
import type {
  ChunkRecord,
  ContentKind,
  DocumentRecord,
  EvaluationRecord,
  EvaluationStats,
  LexicalSearchParams,
  QueryRecord,
  QueryRecordStatus,
  ScoredChunk,
  StoreStats,
  UserRecord,
  VectorIndexStatus,
  VectorSearchParams,
} from '../types/domain.js';

export interface CreateUserInput {
  email: string;
  name: string;
  passwordHash: string;
  role?: 'user' | 'admin';
}

export interface CreateDocumentInput {
  userId: string;
  title: string;
  originalName: string;
  storagePath: string | null;
  /** Storage backend and Cloudinary metadata (optional for legacy/local documents). */
  storageBackend?: DocumentRecord['storageBackend'];
  cloudinaryPublicId?: string | null;
  cloudinaryResourceType?: string | null;
  cloudinaryDeliveryType?: string | null;
  cloudinaryFormat?: string | null;
  mimeType: string;
  sizeBytes: number;
  /** Optional website-ingestion metadata (absent for PDF uploads). */
  sourceType?: 'pdf' | 'website';
  websiteUrl?: string | null;
  crawl?: DocumentRecord['crawl'];
}

export interface CreateChunkInput {
  documentId: string;
  userId: string;
  ordinal: number;
  text: string;
  embedding: number[];
  page: number | null;
  charStart: number | null;
  charEnd: number | null;
  /** Structural role of the chunk text (primary, index, toc, ...). */
  contentKind?: ContentKind;
  /** Optional website-ingestion metadata (absent for PDF chunks). */
  sourceType?: 'pdf' | 'website';
  pageUrl?: string | null;
  pageTitle?: string | null;
  websiteUrl?: string | null;
}

export interface ListDocumentsOptions {
  search?: string;
  status?: DocumentRecord['status'];
}

export interface ListChunksOptions {
  limit?: number;
  skip?: number;
}

/**
 * Lightweight per-chunk reference used by website ingestion: page URL + ordinal
 * only, never the chunk text or embedding, so resume/dedupe checks stay cheap
 * and memory-bounded even for very large documents.
 */
export interface ChunkRef {
  pageUrl: string | null;
  ordinal: number;
}

export interface CreateUnansweredQueryInput {
  userId: string;
  question: string;
}

/**
 * Fields accepted when persisting an evaluation. Any audit field on
 * EvaluationRecord may be supplied; the stores default what is missing, so new
 * fields never require a migration of existing records.
 */
export interface CreateEvaluationInput extends Partial<Omit<EvaluationRecord, 'id' | 'userId' | 'createdAt'>> {
  userId: string;
  question: string;
  answer: string;
}

export interface ListUnansweredQueriesOptions {
  status?: QueryRecordStatus;
}

export interface Store {
  readonly driver: 'atlas' | 'memory';
  init(): Promise<void>;
  close(): Promise<void>;
  /** True when the datastore can answer `$vectorSearch` natively. */
  readonly nativeVectorSearch: boolean;

  // ---- users ----
  createUser(input: CreateUserInput): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  updateUser(id: string, patch: Partial<Pick<UserRecord, 'name' | 'email' | 'passwordHash'>>): Promise<UserRecord | null>;

  // ---- documents ----
  createDocument(input: CreateDocumentInput): Promise<DocumentRecord>;
  listDocuments(userId: string, options?: ListDocumentsOptions): Promise<DocumentRecord[]>;
  getDocument(id: string, userId: string): Promise<DocumentRecord | null>;
  updateDocument(id: string, userId: string, patch: Partial<DocumentRecord>): Promise<DocumentRecord | null>;
  deleteDocument(id: string, userId: string): Promise<boolean>;

  // ---- chunks ----
  insertChunks(chunks: CreateChunkInput[]): Promise<ChunkRecord[]>;
  listChunks(documentId: string, options?: ListChunksOptions): Promise<ChunkRecord[]>;
  /** Page URL + ordinal for every chunk of a document (no text/embedding). */
  listChunkRefs(documentId: string): Promise<ChunkRef[]>;
  getChunk(id: string, userId: string): Promise<ChunkRecord | null>;
  updateChunk(id: string, userId: string, patch: Partial<Pick<ChunkRecord, 'text' | 'embedding' | 'edited'>>): Promise<
    ChunkRecord | null
  >;
  deleteChunk(id: string, userId: string): Promise<boolean>;
  deleteChunksByDocument(documentId: string, userId: string): Promise<number>;
  countChunksByDocument(documentId: string): Promise<number>;
  /** Recompute cached chunkCount on a document (Mongo aggregation). */
  syncChunkCounts(documentId: string): Promise<number>;

  // ---- vector search ----
  vectorSearch(params: VectorSearchParams): Promise<ScoredChunk[]>;
  /** Keyword retrieval (Mongo $text / in-memory BM25) for hybrid fusion. */
  lexicalSearch(params: LexicalSearchParams): Promise<ScoredChunk[]>;

  // ---- evaluations ----
  createEvaluation(input: CreateEvaluationInput): Promise<EvaluationRecord>;
  listEvaluations(
    userId: string,
    options?: { limit?: number; skip?: number; mode?: 'online' | 'offline' },
  ): Promise<{ items: EvaluationRecord[]; total: number }>;
  getEvaluation(id: string, userId: string): Promise<EvaluationRecord | null>;
  evaluationStats(userId?: string): Promise<EvaluationStats>;

  // ---- unanswered queries (Queries Management) ----
  createUnansweredQuery(input: CreateUnansweredQueryInput): Promise<QueryRecord>;
  listUnansweredQueries(userId: string, options?: ListUnansweredQueriesOptions): Promise<QueryRecord[]>;
  getUnansweredQuery(id: string, userId: string): Promise<QueryRecord | null>;
  /** Only the status ever changes (pending -> indexed); the text is immutable. */
  updateUnansweredQuery(id: string, userId: string, patch: Partial<Pick<QueryRecord, 'status'>>): Promise<
    QueryRecord | null
  >;
  deleteUnansweredQuery(id: string, userId: string): Promise<boolean>;
  countUnansweredQueries(userId: string, status?: QueryRecordStatus): Promise<number>;

  // ---- diagnostics ----
  stats(): Promise<StoreStats>;
  /** Cheap connectivity probe: true when the datastore can serve queries. */
  isConnected(): boolean;
  /** Last known vector-index state (cached; see refreshVectorIndexStatus). */
  getVectorIndexStatus(): VectorIndexStatus;
  /**
   * Probe the vector search index and cache the result briefly. Never throws:
   * probe failures are recorded as `ready: null` (unknown) with a detail
   * message so health endpoints can report the real state honestly.
   */
  refreshVectorIndexStatus(force?: boolean): Promise<VectorIndexStatus>;
}