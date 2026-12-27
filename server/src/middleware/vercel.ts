/**
 * URL normalisation for the single-project Vercel deployment.
 *
 * `vercel.json` rewrites `/api/:path*` to the single Express function
 * `api/index.ts` via `?__path=/api/:path*`. Depending on the Vercel routing
 * layer, the function may receive the original path or the collapsed `/api`
 * path with `__path`; this restores the `/api/...` URL that the Express
 * routers are mounted at, preserving all original query parameters.
 */
import type { IncomingMessage } from 'node:http';

export function restoreApiUrl(req: IncomingMessage): void {
  const raw = req.url ?? '/';
  const qAt = raw.indexOf('?');
  const pathname = qAt >= 0 ? raw.slice(0, qAt) : raw;
  const params = new URLSearchParams(qAt >= 0 ? raw.slice(qAt + 1) : '');
  const forwarded = params.get('__path');

  if (forwarded) {
    params.delete('__path');
    const fqAt = forwarded.indexOf('?');
    const forwardedPath = fqAt >= 0 ? forwarded.slice(0, fqAt) : forwarded;
    const forwardedParams = new URLSearchParams(fqAt >= 0 ? forwarded.slice(fqAt + 1) : '');
    for (const [key, value] of params) forwardedParams.append(key, value);
    const query = forwardedParams.toString();
    const apiPath = forwardedPath.startsWith('/api')
      ? forwardedPath
      : `/api${forwardedPath.startsWith('/') ? forwardedPath : `/${forwardedPath}`}`;
    req.url = `${apiPath}${query ? `?${query}` : ''}`;
    return;
  }

  if (!pathname.startsWith('/api')) {
    req.url = `/api${raw.startsWith('/') ? raw : `/${raw}`}`;
  }
}
