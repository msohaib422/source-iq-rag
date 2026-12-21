import { env } from '../config/env.js';

export interface RagRuntimeConfig {
  selfRagEnabled: boolean;
  cragEnabled: boolean;
  onlineEvalEnabled: boolean;
  maxRetries: number;
  correctThreshold: number;
  ambiguousThreshold: number;
  /** Hybrid dense + lexical retrieval with RRF fusion. */
  hybridEnabled: boolean;
  /** Feature reranking after fusion. */
  rerankEnabled: boolean;
  /** Semantic LLM-as-judge evaluation (falls back to deterministic checks). */
  llmJudgeEnabled: boolean;
}

let config: RagRuntimeConfig = {
  selfRagEnabled: env.SELF_RAG_ENABLED,
  cragEnabled: env.CRAG_ENABLED,
  onlineEvalEnabled: env.RAG_ONLINE_EVAL,
  maxRetries: env.RAG_MAX_RETRIES,
  correctThreshold: env.RAG_CORRECT_THRESHOLD,
  ambiguousThreshold: env.RAG_AMBIGUOUS_THRESHOLD,
  hybridEnabled: env.RAG_HYBRID_ENABLED,
  rerankEnabled: env.RAG_RERANK_ENABLED,
  llmJudgeEnabled: env.RAG_LLM_JUDGE,
};

export function getRagConfig(): RagRuntimeConfig {
  return { ...config };
}

export function setRagConfig(patch: Partial<RagRuntimeConfig>): RagRuntimeConfig {
  config = { ...config, ...patch };
  if (config.maxRetries < 0) config.maxRetries = 0;
  if (config.maxRetries > 5) config.maxRetries = 5;
  return { ...config };
}
