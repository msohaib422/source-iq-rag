/**
 * Every hosted provider SourceIQ supports (Groq, Mistral, OpenRouter, OpenAI)
 * exposes an OpenAI-compatible `/chat/completions` endpoint, so a single
 * implementation covers all of them by varying `baseURL` + `apiKey`.
 */
import OpenAI from 'openai';
import { env } from '../../config/env.js';
import {
  LlmConfigurationError,
  type LlmCompletionRequest,
  type LlmCompletionResult,
  type LlmProvider,
  type LlmProviderInfo,
} from './types.js';

/** Abort-aware sleep used between retry attempts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Request aborted.'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Request aborted.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Rate limits, 5xx and network/timeout failures are worth retrying; 4xx are not. */
export function isTransientLlmError(err: unknown): boolean {
  const e = err as { status?: number; code?: string; name?: string; message?: string };
  if (typeof e?.status === 'number') {
    return [408, 409, 425, 429, 500, 502, 503, 504].includes(e.status);
  }
  if (e?.code && ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(e.code)) {
    return true;
  }
  if (e?.name && /APIConnection|Timeout|AbortError/i.test(e.name)) return e.name !== 'AbortError';
  const message = (e?.message ?? '').toLowerCase();
  return /rate limit|overloaded|temporarily unavailable|timeout|socket hang up|fetch failed/.test(message);
}

/** Milliseconds the provider asked us to wait, from headers or the message text. */
export function retryAfterMs(err: unknown): number {
  const e = err as { headers?: Record<string, string>; message?: string };
  const header = e?.headers?.['retry-after'] ?? e?.headers?.['Retry-After'];
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  }
  const match = /try again in ([\d.]+)\s*(ms|s)?/i.exec(e?.message ?? '');
  if (match) {
    const value = Number(match[1]);
    return match[2] === 'ms' ? value : value * 1000;
  }
  return 0;
}

export interface OpenAiCompatibleConfig {
  name: string;
  defaultBaseUrl: string;
  apiKeyEnvHint: string;
  model: string;
  apiKey?: string;
  baseUrl?: string;
}

export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: string;
  readonly model: string;

  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly apiKeyEnvHint: string;
  private readonly disabled: boolean;
  private client: OpenAI | null = null;

  constructor(private readonly config: OpenAiCompatibleConfig) {
    this.name = config.name;
    this.model = config.model;
    this.baseUrl = (config.baseUrl?.trim() || config.defaultBaseUrl).replace(/\/+$/, '');
    this.apiKey = config.apiKey?.trim() || undefined;
    this.apiKeyEnvHint = config.apiKeyEnvHint;
    this.disabled = env.DISABLE_LLM_REMOTE;
  }

  info(): LlmProviderInfo {
    if (this.disabled) {
      return {
        name: this.name,
        model: this.model,
        status: 'disabled',
        detail: 'DISABLE_LLM_REMOTE=true (test mode) - no outbound calls will be made.',
      };
    }
    if (!this.apiKey) {
      return {
        name: this.name,
        model: this.model,
        status: 'missing-credentials',
        detail: `Set LLM_API_KEY (${this.apiKeyEnvHint}) to enable ${this.name}.`,
      };
    }
    return { name: this.name, model: this.model, status: 'ready', detail: `endpoint ${this.baseUrl}` };
  }

  private ensureClient(): OpenAI {
    if (this.client) return this.client;
    if (this.disabled) {
      throw new LlmConfigurationError(
        `Remote LLM calls are disabled (DISABLE_LLM_REMOTE=true) but LLM_PROVIDER=${this.name}. ` +
          'Set LLM_PROVIDER=mock for offline development/tests.',
      );
    }
    if (!this.apiKey) {
      throw new LlmConfigurationError(
        `No API key configured for LLM provider "${this.name}". Set LLM_API_KEY in server/.env.`,
      );
    }
    this.client = new OpenAI({
      apiKey: this.apiKey,
      baseURL: this.baseUrl,
      // Retries are handled by withRetry() so transient errors get backoff and
      // jitter and can be classified/logged - one retry policy, not two.
      maxRetries: 0,
      timeout: env.LLM_TIMEOUT_MS,
    });
    return this.client;
  }

  private toMessages(request: LlmCompletionRequest) {
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
    if (request.system) messages.push({ role: 'system', content: request.system });
    for (const m of request.messages) messages.push({ role: m.role, content: m.content });
    return messages;
  }

  async complete(request: LlmCompletionRequest): Promise<string> {
    return (await this.completeDetailed(request)).text;
  }

  async completeDetailed(request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    const client = this.ensureClient();
    const response = await this.withRetry(
      () =>
        client.chat.completions.create(
          {
            model: this.model,
            messages: this.toMessages(request),
            temperature: request.temperature ?? env.LLM_TEMPERATURE,
            max_tokens: request.maxTokens ?? env.LLM_MAX_TOKENS,
          },
          { signal: request.signal },
        ),
      request.signal,
    );
    const content = response.choices?.[0]?.message?.content;
    if (!content) {
      throw new LlmConfigurationError(`${this.name} returned an empty completion.`);
    }
    const usage = response.usage;
    return {
      text: content.trim(),
      usage: usage
        ? {
            promptTokens: usage.prompt_tokens ?? 0,
            completionTokens: usage.completion_tokens ?? 0,
            totalTokens: usage.total_tokens ?? (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0),
          }
        : null,
    };
  }

  /**
   * Bounded retry with exponential backoff and jitter for transient provider
   * failures only (rate limits, 5xx, network errors, timeouts). A 4xx caused by
   * the request itself is never retried.
   */
  private async withRetry<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const maxAttempts = env.LLM_MAX_ATTEMPTS;
    let lastError: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (signal?.aborted || !isTransientLlmError(err) || attempt === maxAttempts - 1) throw err;
        // Providers tell us when to come back (retry-after header or
        // "try again in 17s" in the message); honour it, capped.
        const hinted = retryAfterMs(err);
        const backoff = Math.min(8000, 400 * 2 ** attempt) * (0.5 + Math.random() * 0.5);
        const delay = Math.min(60_000, Math.max(backoff, hinted));
        console.warn(
          `  ! ${this.name} transient error (attempt ${attempt + 1}/${maxAttempts}), ` +
            `retrying in ${Math.round(delay)}ms: ${(err as Error)?.message ?? String(err)}`,
        );
        await sleep(delay, signal);
      }
    }
    throw lastError;
  }

  async *stream(request: LlmCompletionRequest): AsyncGenerator<string, void, unknown> {
    const client = this.ensureClient();
    // Retry only while establishing the stream: once tokens are flowing, a
    // retry would duplicate text already delivered to the client.
    const iterator = await this.withRetry(
      () =>
        client.chat.completions.create(
          {
            model: this.model,
            messages: this.toMessages(request),
            temperature: request.temperature ?? env.LLM_TEMPERATURE,
            max_tokens: request.maxTokens ?? env.LLM_MAX_TOKENS,
            stream: true,
          },
          { signal: request.signal },
        ),
      request.signal,
    );
    for await (const part of iterator) {
      const delta = part.choices?.[0]?.delta?.content;
      if (delta) yield delta;
    }
  }
}