/**
 * Single-project Vercel routing: the rewrite in vercel.json forwards the
 * original `/api/...` path via `__path`. These tests ensure Express always
 * sees the path its routers are mounted at, with original query params intact.
 */
import { describe, expect, it } from 'vitest';
import type { IncomingMessage } from 'node:http';
import { restoreApiUrl } from '../src/middleware/vercel.js';

function req(url: string): IncomingMessage {
  return { url } as IncomingMessage;
}

describe('restoreApiUrl', () => {
  it('restores the original path from the Vercel rewrite param', () => {
    const r = req('/api?__path=/api/chat/stream');
    restoreApiUrl(r);
    expect(r.url).toBe('/api/chat/stream');
  });

  it('preserves the original query string alongside __path', () => {
    const r = req('/api?__path=/api/evaluations&limit=5&mode=online');
    restoreApiUrl(r);
    expect(r.url).toBe('/api/evaluations?limit=5&mode=online');
  });

  it('accepts Vercel preserving the original path directly', () => {
    const r = req('/api/documents/123/chunks?limit=10');
    restoreApiUrl(r);
    expect(r.url).toBe('/api/documents/123/chunks?limit=10');
  });

  it('strips __path when the original path was preserved', () => {
    const r = req('/api/health?__path=/api/health&verbose=1');
    restoreApiUrl(r);
    expect(r.url).toBe('/api/health?verbose=1');
  });

  it('handles direct invocation of /api or /api/index', () => {
    const cases: Array<[string, string]> = [
      ['/', '/api/'],
      ['/index', '/api/index'],
      ['/index?__path=/api/health/ready', '/api/health/ready'],
    ];
    for (const [input, expected] of cases) {
      const r = req(input);
      restoreApiUrl(r);
      expect(r.url).toBe(expected);
    }
  });

  it('decodes a forwarded path without a leading /api prefix', () => {
    const r = req('/api?__path=health');
    restoreApiUrl(r);
    expect(r.url).toBe('/api/health');
  });
});
