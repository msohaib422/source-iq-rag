/**
 * Single Vercel Function serving the entire Express API.
 *
 * `vercel.json` routes `/api/:path*` to `/api?__path=/api/:path*` and serves the
 * built Vite client (`client/dist`) with an SPA fallback for every other path.
 * Importing `express` here also lets Vercel recognise this as an Express app,
 * so its Node.js body helpers do not pre-consume request streams (multer and
 * SSE streaming need the raw Node request/response).
 */
import express from 'express';
import { createApp } from '../server/src/app.js';
import { getContext } from '../server/src/context.js';
import { ensureServerlessReady } from '../server/src/middleware/index.js';
import { restoreApiUrl } from '../server/src/middleware/vercel.js';

const handler = express();
// 1. Normalise the path before Express routing.
handler.use((req, _res, next) => {
  restoreApiUrl(req);
  next();
});
// 2. Connect/reuse the datastore and provision the admin on first invocation.
handler.use((_req, _res, next) => {
  ensureServerlessReady(getContext()).then(() => next(), next);
});
// 3. Delegate to the exact same Express app used by local dev and `npm start`.
handler.use(createApp());

export default handler;
