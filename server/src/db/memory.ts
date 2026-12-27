/**
 * In-process datastore.
 *
 * Used when MONGODB_URI is not configured and by the automated test-suite. It
 * implements the exact `Store` contract, including a genuine cosine-similarity
 * vector index, so the full RAG pipeline (ingest -> chunk -> embed -> retrieve
 * -> cite) is exercised end to end without any external service.
 *
 * Data is namespaced per test run via `reset()` so suites never leak into
 * each other.
 */
import { randomUUID } from 'node:crypto';
import type {
  ChunkRecord,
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
import type {
  ChunkRef,
  CreateChunkInput,
  CreateDocumentInput,
  CreateEvaluationInput,
  CreateUnansweredQueryInput,
  CreateUserInput,
  ListChunksOptions,
  ListDocumentsOptions,
  ListUnansweredQueriesOptions,
  Store,
} from './store.js';
import { cosineSimilarity } from '../services/embeddings.js';
import { tokenize } from '../services/textStructure.js';

interface Collections {
  users: Map<string, UserRecord>;
  documents: Map<string, DocumentRecord>;
  chunks: Map<string, ChunkRecord>;
  queries: Map<string, QueryRecord>;
  evaluations: Map<string, EvaluationRecord>;
}

function emptyCollections(): Collections {
  return {
    users: new Map(),
    documents: new Map(),
    chunks: new Map(),
    queries: new Map(),
    evaluations: new Map(),
  };
}

export class MemoryStore implements Store {
  readonly driver = 'memory' as const;
  readonly nativeVectorSearch = false;

  private db = emptyCollections();
  /** userId -> chunk ids, so vector search can scope without a full scan. */
  private indexByUser = new Map<string, Set<string>>();

  async init(): Promise<void> {
    this.reset();
  }

  async close(): Promise<void> {
    this.reset();
  }

  reset(): void {
    this.db = emptyCollections();
    this.indexByUser.clear();
  }

  // ---- users ----

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    const email = input.email.toLowerCase();
    if (this.db.users.has(email)) {
      const err = new Error('E11000 duplicate key error collection: users index: email_1') as Error & { code?: number };
      err.code = 11000;
      throw err;
    }
    const user: UserRecord = {
      id: randomUUID(),
      email,
      name: input.name,
      passwordHash: input.passwordHash,
      role: input.role ?? 'user',
      createdAt: new Date(),
    };
    this.db.users.set(email, user);
    return { ...user };
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const user = this.db.users.get(email.toLowerCase());
    return user ? { ...user } : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    for (const user of this.db.users.values()) {
      if (user.id === id) return { ...user };
    }
    return null;
  }

  async updateUser(
    id: string,
    patch: Partial<Pick<UserRecord, 'name' | 'email' | 'passwordHash'>>,
  ): Promise<UserRecord | null> {
    let currentEmail: string | null = null;
    for (const [email, user] of this.db.users) {
      if (user.id === id) {
        currentEmail = email;
        break;
      }
    }
    if (!currentEmail) return null;
    const user = this.db.users.get(currentEmail)!;

    if (patch.email !== undefined && patch.email !== user.email) {
      const nextEmail = patch.email.toLowerCase();
      if (this.db.users.has(nextEmail)) {
        const err = new Error('E11000 duplicate key error collection: users index: email_1') as Error & { code?: number };
        err.code = 11000;
        throw err;
      }
      this.db.users.delete(currentEmail);
      user.email = nextEmail;
      this.db.users.set(nextEmail, user);
    }
    if (patch.name !== undefined) user.name = patch.name;
    if (patch.passwordHash !== undefined) user.passwordHash = patch.passwordHash;
    return { ...user };
  }

  // ---- documents ----

  async createDocument(input: CreateDocumentInput): Promise<DocumentRecord> {
    const now = new Date();
    const doc: DocumentRecord = {
      id: randomUUID(),
      userId: input.userId,
      title: input.title,
      originalName: input.originalName,
      storagePath: input.storagePath,
      ...(input.storageBackend !== undefined ? { storageBackend: input.storageBackend } : {}),
      ...(input.cloudinaryPublicId !== undefined ? { cloudinaryPublicId: input.cloudinaryPublicId } : {}),
      ...(input.cloudinaryResourceType !== undefined
        ? { cloudinaryResourceType: input.cloudinaryResourceType }
        : {}),
      ...(input.cloudinaryDeliveryType !== undefined
        ? { cloudinaryDeliveryType: input.cloudinaryDeliveryType }
        : {}),
      ...(input.cloudinaryFormat !== undefined ? { cloudinaryFormat: input.cloudinaryFormat } : {}),
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      pageCount: 0,
      charCount: 0,
      chunkCount: 0,
      status: 'pending',
      error: null,
      ...(input.sourceType !== undefined ? { sourceType: input.sourceType } : {}),
      ...(input.websiteUrl !== undefined ? { websiteUrl: input.websiteUrl } : {}),
      ...(input.crawl !== undefined ? { crawl: input.crawl } : {}),
      createdAt: now,
      updatedAt: now,
    };
    this.db.documents.set(doc.id, doc);
    return { ...doc };
  }

  async listDocuments(userId: string, options: ListDocumentsOptions = {}): Promise<DocumentRecord[]> {
    const needle = options.search?.trim().toLowerCase();
    return [...this.db.documents.values()]
      .filter((d) => d.userId === userId)
      .filter((d) => (options.status ? d.status === options.status : true))
      .filter((d) =>
        needle ? d.title.toLowerCase().includes(needle) || d.originalName.toLowerCase().includes(needle) : true,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((d) => ({ ...d }));
  }

  async getDocument(id: string, userId: string): Promise<DocumentRecord | null> {
    const doc = this.db.documents.get(id);
    if (!doc || doc.userId !== userId) return null;
    return { ...doc };
  }

  async updateDocument(id: string, userId: string, patch: Partial<DocumentRecord>): Promise<DocumentRecord | null> {
    const doc = this.db.documents.get(id);
    if (!doc || doc.userId !== userId) return null;
    const keys = [
      'title', 'status', 'error', 'pageCount', 'charCount', 'chunkCount', 'storagePath',
      'storageBackend', 'cloudinaryPublicId', 'cloudinaryResourceType',
      'cloudinaryDeliveryType', 'cloudinaryFormat',
      'sizeBytes', 'sourceType', 'websiteUrl', 'crawl',
    ] as const;
    for (const key of keys) {
      if (patch[key] !== undefined) (doc as unknown as Record<string, unknown>)[key] = patch[key];
    }
    doc.updatedAt = new Date();
    return { ...doc };
  }

  async deleteDocument(id: string, userId: string): Promise<boolean> {
    const doc = this.db.documents.get(id);
    if (!doc || doc.userId !== userId) return false;
    this.db.documents.delete(id);
    for (const [chunkId, chunk] of this.db.chunks) {
      if (chunk.documentId === id) this.db.chunks.delete(chunkId);
    }
    return true;
  }

  // ---- chunks ----

  private trackChunk(chunk: ChunkRecord) {
    let set = this.indexByUser.get(chunk.userId);
    if (!set) {
      set = new Set();
      this.indexByUser.set(chunk.userId, set);
    }
    set.add(chunk.id);
  }

  async insertChunks(chunks: CreateChunkInput[]): Promise<ChunkRecord[]> {
    const now = new Date();
    const created = chunks.map((c) => {
      const chunk: ChunkRecord = {
        id: randomUUID(),
        documentId: c.documentId,
        userId: c.userId,
        ordinal: c.ordinal,
        text: c.text,
        embedding: [...c.embedding],
        page: c.page,
        charStart: c.charStart,
        charEnd: c.charEnd,
        edited: false,
        ...(c.contentKind !== undefined ? { contentKind: c.contentKind } : {}),
        ...(c.sourceType !== undefined ? { sourceType: c.sourceType } : {}),
        ...(c.pageUrl !== undefined ? { pageUrl: c.pageUrl } : {}),
        ...(c.pageTitle !== undefined ? { pageTitle: c.pageTitle } : {}),
        ...(c.websiteUrl !== undefined ? { websiteUrl: c.websiteUrl } : {}),
        createdAt: now,
        updatedAt: now,
      };
      this.db.chunks.set(chunk.id, chunk);
      this.trackChunk(chunk);
      return { ...chunk };
    });
    return created;
  }

  async listChunks(documentId: string, options: ListChunksOptions = {}): Promise<ChunkRecord[]> {
    const all = [...this.db.chunks.values()]
      .filter((c) => c.documentId === documentId)
      .sort((a, b) => a.ordinal - b.ordinal);
    const skip = options.skip ?? 0;
    const limit = options.limit ?? all.length;
    return all.slice(skip, skip + limit).map((c) => ({ ...c, embedding: [] }));
  }

  async listChunkRefs(documentId: string): Promise<ChunkRef[]> {
    return [...this.db.chunks.values()]
      .filter((c) => c.documentId === documentId)
      .map((c) => ({ pageUrl: c.pageUrl ?? null, ordinal: c.ordinal }));
  }

  async getChunk(id: string, userId: string): Promise<ChunkRecord | null> {
    const chunk = this.db.chunks.get(id);
    if (!chunk || chunk.userId !== userId) return null;
    return { ...chunk };
  }

  async updateChunk(
    id: string,
    userId: string,
    patch: Partial<Pick<ChunkRecord, 'text' | 'embedding' | 'edited'>>,
  ): Promise<ChunkRecord | null> {
    const chunk = this.db.chunks.get(id);
    if (!chunk || chunk.userId !== userId) return null;
    if (patch.text !== undefined) chunk.text = patch.text;
    if (patch.embedding !== undefined) chunk.embedding = [...patch.embedding];
    if (patch.edited !== undefined) chunk.edited = patch.edited;
    chunk.updatedAt = new Date();
    return { ...chunk };
  }

  async deleteChunk(id: string, userId: string): Promise<boolean> {
    const chunk = this.db.chunks.get(id);
    if (!chunk || chunk.userId !== userId) return false;
    this.db.chunks.delete(id);
    this.indexByUser.get(chunk.userId)?.delete(id);
    const doc = this.db.documents.get(chunk.documentId);
    if (doc && doc.userId === userId) doc.chunkCount = Math.max(0, doc.chunkCount - 1);
    return true;
  }

  async deleteChunksByDocument(documentId: string, userId: string): Promise<number> {
    let removed = 0;
    for (const [chunkId, chunk] of this.db.chunks) {
      if (chunk.documentId === documentId && chunk.userId === userId) {
        this.db.chunks.delete(chunkId);
        this.indexByUser.get(chunk.userId)?.delete(chunkId);
        removed += 1;
      }
    }
    return removed;
  }

  async countChunksByDocument(documentId: string): Promise<number> {
    let count = 0;
    for (const chunk of this.db.chunks.values()) if (chunk.documentId === documentId) count += 1;
    return count;
  }

  async syncChunkCounts(documentId: string): Promise<number> {
    const count = await this.countChunksByDocument(documentId);
    const doc = this.db.documents.get(documentId);
    if (doc) doc.chunkCount = count;
    return count;
  }

  // ---- vector search ----

  async vectorSearch(params: VectorSearchParams): Promise<ScoredChunk[]> {
    const scope = this.indexByUser.get(params.userId) ?? new Set<string>();
    const allowedDocs = params.documentIds?.length ? new Set(params.documentIds) : null;

    const scored: ScoredChunk[] = [];
    for (const chunkId of scope) {
      const chunk = this.db.chunks.get(chunkId);
      if (!chunk) continue;
      if (allowedDocs && !allowedDocs.has(chunk.documentId)) continue;
      if (chunk.embedding.length !== params.queryEmbedding.length) continue;
      scored.push({ chunk: { ...chunk }, score: cosineSimilarity(chunk.embedding, params.queryEmbedding) });
    }

    scored.sort((a, b) => b.score - a.score);
    const limited = scored.slice(0, params.limit);
    return params.minScore === undefined ? limited : limited.filter((s) => s.score >= params.minScore!);
  }

  /**
   * In-memory BM25 - the lexical half of hybrid retrieval under the MemoryStore
   * (the Mongo driver uses the `$text` index instead). Statistics are computed
   * over the scoped collection so results match a document-scoped query.
   */
  async lexicalSearch(params: LexicalSearchParams): Promise<ScoredChunk[]> {
    const scope = this.indexByUser.get(params.userId) ?? new Set<string>();
    const allowedDocs = params.documentIds?.length ? new Set(params.documentIds) : null;
    const chunks: ChunkRecord[] = [];
    for (const chunkId of scope) {
      const chunk = this.db.chunks.get(chunkId);
      if (!chunk) continue;
      if (allowedDocs && !allowedDocs.has(chunk.documentId)) continue;
      chunks.push(chunk);
    }
    if (!chunks.length) return [];

    const qTerms = [...new Set(tokenize(params.query))];
    if (!qTerms.length) return [];

    const k1 = 1.5;
    const b = 0.75;
    const docs = chunks.map((c) => tokenize(c.text));
    const avgLen = docs.reduce((sum, d) => sum + d.length, 0) / (docs.length || 1);
    const df = new Map<string, number>();
    for (const terms of docs) for (const t of new Set(terms)) df.set(t, (df.get(t) ?? 0) + 1);
    const N = docs.length;

    const scored: ScoredChunk[] = chunks.map((chunk, i) => {
      const terms = docs[i] ?? [];
      const tf = new Map<string, number>();
      for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1);
      let score = 0;
      for (const q of qTerms) {
        const f = tf.get(q) ?? 0;
        if (!f) continue;
        const n = df.get(q) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        score += (idf * (f * (k1 + 1))) / (f + k1 * (1 - b + (b * terms.length) / (avgLen || 1)));
      }
      return { chunk: { ...chunk }, score };
    });

    return scored
      .filter((s) => s.score > 0)
      .sort((a, b2) => b2.score - a.score)
      .slice(0, params.limit);
  }

  // ---- evaluations ----

  async createEvaluation(input: CreateEvaluationInput): Promise<EvaluationRecord> {
    const record: EvaluationRecord = {
      id: randomUUID(),
      userId: input.userId,
      question: input.question,
      answer: input.answer,
      retrievedChunkIds: input.retrievedChunkIds ?? [],
      retrievedDocumentIds: input.retrievedDocumentIds ?? [],
      retrievalScores: input.retrievalScores ?? [],
      retrievalQuality: input.retrievalQuality ?? null,
      faithfulnessScore: input.faithfulnessScore ?? null,
      answerRelevancyScore: input.answerRelevancyScore ?? null,
      contextPrecision: input.contextPrecision ?? null,
      contextRecall: input.contextRecall ?? null,
      answerCorrectness: input.answerCorrectness ?? null,
      hallucinationFindings: input.hallucinationFindings ?? [],
      retryCount: input.retryCount ?? 0,
      selfRagDecisions: input.selfRagDecisions ?? [],
      cragActions: input.cragActions ?? [],
      processingTimeMs: input.processingTimeMs ?? null,
      tokenUsage: input.tokenUsage ?? null,
      estimatedCost: input.estimatedCost ?? null,
      mode: input.mode ?? 'online',
      benchmarkId: input.benchmarkId ?? null,
      documentIds: input.documentIds ?? [],
      expectedAnswer: input.expectedAnswer ?? null,
      retrievalCandidates: input.retrievalCandidates ?? [],
      selectedContextChunkIds: input.selectedContextChunkIds ?? [],
      citationValidation: input.citationValidation ?? null,
      answerStatus: input.answerStatus ?? null,
      abstentionReason: input.abstentionReason ?? null,
      retrievalSufficient: input.retrievalSufficient ?? null,
      retrievalRecallAtK: input.retrievalRecallAtK ?? null,
      retrievalPrecisionAtK: input.retrievalPrecisionAtK ?? null,
      mrr: input.mrr ?? null,
      ndcgAtK: input.ndcgAtK ?? null,
      evaluationMethod: input.evaluationMethod ?? null,
      evaluationVersion: input.evaluationVersion ?? null,
      judgeModel: input.judgeModel ?? null,
      promptVersion: input.promptVersion ?? null,
      tokenUsageSource: input.tokenUsageSource ?? null,
      providerPromptTokens: input.providerPromptTokens ?? null,
      providerCompletionTokens: input.providerCompletionTokens ?? null,
      createdAt: new Date(),
    };
    this.db.evaluations.set(record.id, record);
    return { ...record };
  }

  async listEvaluations(
    userId: string,
    options: { limit?: number; skip?: number; mode?: 'online' | 'offline' } = {},
  ): Promise<{ items: EvaluationRecord[]; total: number }> {
    const limit = options.limit ?? 50;
    const skip = options.skip ?? 0;
    let all = [...this.db.evaluations.values()]
      .filter((e) => e.userId === userId)
      .filter((e) => (options.mode ? e.mode === options.mode : true))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const total = all.length;
    all = all.slice(skip, skip + limit);
    return { items: all.map((e) => ({ ...e })), total };
  }

  async getEvaluation(id: string, userId: string): Promise<EvaluationRecord | null> {
    const record = this.db.evaluations.get(id);
    if (!record || record.userId !== userId) return null;
    return { ...record };
  }

  async evaluationStats(userId?: string): Promise<EvaluationStats> {
    const all = [...this.db.evaluations.values()].filter((e) => (userId ? e.userId === userId : true));
    const total = all.length;
    const avg = (vals: (number | null | undefined)[]) => {
      const nums = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    };
    const halluc = all.filter((e) => (e.hallucinationFindings?.length ?? 0) > 0).length;
    const measured = all.filter((e) => e.retrievalSufficient !== null && e.retrievalSufficient !== undefined);
    const sufficient = measured.filter((e) => e.retrievalSufficient === true).length;
    const legacySuccess = all.filter((e) => e.retrievalQuality === 'CORRECT' || (e.retrievedChunkIds?.length ?? 0) > 0).length;
    return {
      total,
      avgFaithfulness: avg(all.map((e) => e.faithfulnessScore)),
      avgAnswerRelevancy: avg(all.map((e) => e.answerRelevancyScore)),
      avgContextPrecision: avg(all.map((e) => e.contextPrecision)),
      avgContextRecall: avg(all.map((e) => e.contextRecall)),
      avgAnswerCorrectness: avg(all.map((e) => e.answerCorrectness)),
      // Evidence-based when available; legacy heuristic only for old records.
      retrievalSuccessRate: measured.length
        ? sufficient / measured.length
        : total
          ? legacySuccess / total
          : null,
      hallucinationRate: total ? halluc / total : null,
      avgLatencyMs: avg(all.map((e) => e.processingTimeMs)),
      avgRetryCount: avg(all.map((e) => e.retryCount)),
      totalTokens: all.reduce((s, e) => s + (e.tokenUsage ?? 0), 0),
      estimatedCost: all.reduce((s, e) => s + (e.estimatedCost ?? 0), 0) || null,
      answered: all.filter((e) => e.answerStatus === 'answered' || e.answerStatus === 'partially_supported').length,
      abstained: all.filter((e) => e.answerStatus === 'abstained').length,
      retrievalFailed: all.filter((e) => e.answerStatus === 'retrieval_failed').length,
      avgCitationPrecision: avg(all.map((e) => e.citationValidation?.precision ?? null)),
    };
  }

  // ---- unanswered queries ----

  async createUnansweredQuery(input: CreateUnansweredQueryInput): Promise<QueryRecord> {
    const now = new Date();
    const record: QueryRecord = {
      id: randomUUID(),
      userId: input.userId,
      question: input.question,
      editedQuestion: null,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    this.db.queries.set(record.id, record);
    return { ...record };
  }

  async listUnansweredQueries(
    userId: string,
    options: ListUnansweredQueriesOptions = {},
  ): Promise<QueryRecord[]> {
    return [...this.db.queries.values()]
      .filter((q) => q.userId === userId)
      .filter((q) => (options.status ? q.status === options.status : true))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((q) => ({ ...q }));
  }

  async getUnansweredQuery(id: string, userId: string): Promise<QueryRecord | null> {
    const record = this.db.queries.get(id);
    if (!record || record.userId !== userId) return null;
    return { ...record };
  }

  async updateUnansweredQuery(
    id: string,
    userId: string,
    patch: Partial<Pick<QueryRecord, 'status'>>,
  ): Promise<QueryRecord | null> {
    const record = this.db.queries.get(id);
    if (!record || record.userId !== userId) return null;
    if (patch.status !== undefined) record.status = patch.status;
    record.updatedAt = new Date();
    return { ...record };
  }

  async deleteUnansweredQuery(id: string, userId: string): Promise<boolean> {
    const record = this.db.queries.get(id);
    if (!record || record.userId !== userId) return false;
    this.db.queries.delete(id);
    return true;
  }

  async countUnansweredQueries(userId: string, status?: QueryRecordStatus): Promise<number> {
    let count = 0;
    for (const record of this.db.queries.values()) {
      if (record.userId !== userId) continue;
      if (status && record.status !== status) continue;
      count += 1;
    }
    return count;
  }

  async stats(): Promise<StoreStats> {
    return {
      users: this.db.users.size,
      documents: this.db.documents.size,
      chunks: this.db.chunks.size,
      vectorSearchBackend: 'in-memory',
    };
  }

  isConnected(): boolean {
    return true;
  }

  getVectorIndexStatus(): VectorIndexStatus {
    return {
      backend: 'memory',
      indexName: null,
      ready: true,
      detail: 'In-memory cosine similarity - no external search index is involved.',
      checkedAt: null,
    };
  }

  async refreshVectorIndexStatus(): Promise<VectorIndexStatus> {
    return this.getVectorIndexStatus();
  }
}