/**
 * Cloudinary PDF storage tests (fully mocked — no live Cloudinary account).
 *
 * Covers upload, cross-instance reprocessing, deletion, failure handling,
 * legacy local documents and Vercel serverless compatibility.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { env, SERVER_ROOT } from '../src/config/env.js';
import { AppContext } from '../src/context.js';
import {
  CLOUDINARY_DELIVERY_TYPE,
  CLOUDINARY_FORMAT,
  CLOUDINARY_RESOURCE_TYPE,
  deletePdf,
  loadPdf,
  setCloudinaryAdapterForTests,
  storePdf,
  type CloudinaryAdapter,
} from '../src/services/pdfStorage.js';
import { auth, createHarness, makePdf, uploadPdf, type TestHarness } from './helpers.js';

const LINES = [
  'SourceIQ Cloudinary Persistence Brief',
  'The verification beacon is ORION-4492.',
  'Original PDFs are stored as authenticated raw assets in Cloudinary.',
  'Reprocessing retrieves the original bytes from durable object storage.',
  'Serverless instances no longer depend on ephemeral /tmp files.',
  'Chunking, embeddings, Atlas Vector Search and citations remain unchanged.',
  'Deleting a document removes its Cloudinary asset and all chunks.',
  'Legacy documents with local storage paths continue to work.',
];

class MockCloudinary implements CloudinaryAdapter {
  uploads: Array<{ buffer: Buffer; publicId: string }> = [];
  urls: Array<{ publicId: string; format: string; type: string; expiresAt: number }> = [];
  destroys: Array<{ publicId: string; resourceType: string; type: string }> = [];
  uploadImpl?: (params: { buffer: Buffer; publicId: string }) => Promise<{ publicId: string }>;
  destroyImpl?: (params: { publicId: string; resourceType: string; type: string }) => Promise<{ result: string }>;

  async uploadPdf(params: { buffer: Buffer; publicId: string }): Promise<{ publicId: string }> {
    this.uploads.push(params);
    if (this.uploadImpl) return this.uploadImpl(params);
    return { publicId: params.publicId };
  }

  privateDownloadUrl(params: {
    publicId: string;
    format: string;
    type: string;
    expiresAt: number;
  }): string {
    this.urls.push(params);
    return `https://api.cloudinary.example/v1_1/test-cloud/raw/download?public_id=${encodeURIComponent(params.publicId)}&expires_at=${params.expiresAt}`;
  }

  async destroyPdf(params: {
    publicId: string;
    resourceType: string;
    type: string;
  }): Promise<{ result: string }> {
    this.destroys.push(params);
    if (this.destroyImpl) return this.destroyImpl(params);
    return { result: 'ok' };
  }
}

const savedEnv = {
  CLOUDINARY_CLOUD_NAME: env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: env.CLOUDINARY_API_SECRET,
  CLOUDINARY_FOLDER: env.CLOUDINARY_FOLDER,
  CLOUDINARY_MAX_UPLOAD_MB: env.CLOUDINARY_MAX_UPLOAD_MB,
  CLOUDINARY_DOWNLOAD_URL_TTL_SECONDS: env.CLOUDINARY_DOWNLOAD_URL_TTL_SECONDS,
  UPLOAD_DIR: env.UPLOAD_DIR,
};

let cloudinaryMock: MockCloudinary;
let downloadBytes: Buffer;
let downloadStatus = 200;
let downloadShouldThrow = false;
let fetchCalls: string[];
let tempUploadDir: string;

function mockFetch(input: Parameters<typeof fetch>[0]): Promise<Response> {
  fetchCalls.push(String(input));
  if (downloadShouldThrow) throw new Error('ECONNRESET');
  return Promise.resolve({
    ok: downloadStatus >= 200 && downloadStatus < 300,
    status: downloadStatus,
    arrayBuffer: async () => downloadBytes.buffer.slice(
      downloadBytes.byteOffset,
      downloadBytes.byteOffset + downloadBytes.byteLength,
    ) as ArrayBuffer,
  } as Response);
}

beforeEach(async () => {
  tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sourceiq-cloudinary-test-'));
  env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  env.CLOUDINARY_API_KEY = 'test-key';
  env.CLOUDINARY_API_SECRET = 'test-secret';
  env.CLOUDINARY_FOLDER = 'sourceiq/documents';
  env.CLOUDINARY_MAX_UPLOAD_MB = 10;
  env.CLOUDINARY_DOWNLOAD_URL_TTL_SECONDS = 120;
  env.UPLOAD_DIR = tempUploadDir;

  cloudinaryMock = new MockCloudinary();
  setCloudinaryAdapterForTests(cloudinaryMock);
  vi.stubGlobal('fetch', mockFetch);
  downloadBytes = makePdf(LINES);
  downloadStatus = 200;
  downloadShouldThrow = false;
  fetchCalls = [];
});

afterEach(async () => {
  setCloudinaryAdapterForTests(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.assign(env, savedEnv);
  await fs.rm(tempUploadDir, { recursive: true, force: true });
});

describe('storePdf / loadPdf / deletePdf', () => {
  it('uploads original PDFs to the dedicated Cloudinary folder as authenticated raw assets', async () => {
    const buffer = makePdf(LINES);
    const stored = await storePdf(buffer, 'Brief.pdf');

    expect(stored.storageBackend).toBe('cloudinary');
    expect(stored.storagePath).toBeNull();
    expect(stored.cloudinaryResourceType).toBe(CLOUDINARY_RESOURCE_TYPE);
    expect(stored.cloudinaryDeliveryType).toBe(CLOUDINARY_DELIVERY_TYPE);
    expect(stored.cloudinaryFormat).toBe(CLOUDINARY_FORMAT);
    expect(stored.cloudinaryPublicId).toMatch(/^sourceiq\/documents\/[0-9a-f-]+\.pdf$/);
    expect(cloudinaryMock.uploads).toHaveLength(1);
    expect(cloudinaryMock.uploads[0]!.buffer).toEqual(buffer);
    expect(cloudinaryMock.uploads[0]!.publicId).toBe(stored.cloudinaryPublicId);
    // Nothing is written to the local upload directory.
    expect(await fs.readdir(tempUploadDir)).toHaveLength(0);
  });

  it('rejects PDFs larger than the configured Cloudinary max upload size', async () => {
    env.CLOUDINARY_MAX_UPLOAD_MB = 1;
    const tooBig = Buffer.concat([makePdf(LINES), Buffer.alloc(1024 * 1024, 32)]);
    await expect(storePdf(tooBig, 'huge.pdf')).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
    expect(cloudinaryMock.uploads).toHaveLength(0);
  });

  it('signs a short-lived download URL and fetches original bytes from Cloudinary', async () => {
    const stored = await storePdf(makePdf(LINES), 'brief.pdf');
    const bytes = await loadPdf(stored, { fetchImpl: mockFetch });

    expect(bytes).toEqual(downloadBytes);
    expect(cloudinaryMock.urls).toHaveLength(1);
    expect(cloudinaryMock.urls[0]!.publicId).toBe(stored.cloudinaryPublicId);
    expect(cloudinaryMock.urls[0]!.format).toBe('pdf');
    expect(cloudinaryMock.urls[0]!.type).toBe('authenticated');
    expect(cloudinaryMock.urls[0]!.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(fetchCalls[0]).toContain('api.cloudinary.example');
  });

  it('destroys the Cloudinary asset with matching resource and delivery types', async () => {
    const stored = await storePdf(makePdf(LINES), 'brief.pdf');
    await deletePdf(stored);

    expect(cloudinaryMock.destroys).toEqual([
      {
        publicId: stored.cloudinaryPublicId,
        resourceType: 'raw',
        type: 'authenticated',
      },
    ]);
  });

  it('treats a missing Cloudinary asset on delete as success', async () => {
    cloudinaryMock.destroyImpl = async () => ({ result: 'not found' });
    const stored = await storePdf(makePdf(LINES), 'brief.pdf');
    await expect(deletePdf(stored)).resolves.toBeUndefined();
  });

  it('keeps legacy local documents readable and deletable', async () => {
    const local = await storePdf(makePdf(LINES), 'legacy.pdf', {
      config: { ...env, CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '' },
    });
    expect(local.storageBackend).toBe('local');
    expect(local.storagePath).toBeTruthy();

    expect(await loadPdf(local)).toEqual(makePdf(LINES));
    await deletePdf(local);
    await expect(fs.access(local.storagePath!)).rejects.toThrow();
    expect(cloudinaryMock.destroys).toHaveLength(0);
  });

  it('reports a missing legacy local file with an actionable 400', async () => {
    const local = await storePdf(makePdf(LINES), 'legacy.pdf', {
      config: { ...env, CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '' },
    });
    await fs.rm(local.storagePath!);
    await expect(loadPdf(local)).rejects.toMatchObject({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });
});

describe('document routes with Cloudinary storage', () => {
  let h: TestHarness;

  beforeEach(async () => {
    h = await createHarness({ withUser: true });
  });

  it('stores the uploaded PDF in Cloudinary and indexes chunks normally', async () => {
    const res = await uploadPdf(h.app, h.token, LINES, 'cloudinary-brief.pdf');

    expect(res.status).toBe(201);
    expect(res.body.document.status).toBe('ready');
    expect(res.body.document.storageBackend).toBe('cloudinary');
    expect(res.body.document.storagePath).toBeNull();
    expect(res.body.document.cloudinaryPublicId).toMatch(/^sourceiq\/documents\/.+\.pdf$/);
    expect(res.body.document.cloudinaryResourceType).toBe('raw');
    expect(res.body.document.cloudinaryDeliveryType).toBe('authenticated');
    expect(res.body.document.cloudinaryFormat).toBe('pdf');
    expect(res.body.document.chunkCount).toBeGreaterThan(0);
    expect(res.body.ingestion.dimensions).toBe(384);
    expect(cloudinaryMock.uploads).toHaveLength(1);
    expect(await fs.readdir(tempUploadDir)).toHaveLength(0);
  });

  it('reprocesses from Cloudinary on a different app instance and keeps document/chunks intact', async () => {
    const upload = await uploadPdf(h.app, h.token, LINES, 'reprocess-brief.pdf');
    const id = upload.body.document.id as string;
    const chunksBefore = await h.store.listChunks(id, { limit: 100 });
    expect(chunksBefore.length).toBeGreaterThan(0);

    // A separate Express app with an empty local /tmp, simulating another
    // Vercel serverless instance handling the reprocess request.
    const otherInstanceApp = createApp(new AppContext(h.store));
    downloadBytes = makePdf(['Reprocessed beacon ZETA-8814', ...LINES]);

    const reindex = await request(otherInstanceApp)
      .post(`/api/documents/${id}/reindex`)
      .set(auth(h.token))
      .send({ reprocess: true })
      .expect(200);

    expect(reindex.body.document.id).toBe(id);
    expect(reindex.body.document.status).toBe('ready');
    expect(reindex.body.ingestion.status).toBe('ready');
    expect(cloudinaryMock.uploads).toHaveLength(1); // no re-upload
    expect(cloudinaryMock.urls).toHaveLength(1);
    expect(fetchCalls).toHaveLength(1);

    const chunksAfter = await h.store.listChunks(id, { limit: 100 });
    expect(chunksAfter.length).toBeGreaterThan(0);
    expect(chunksAfter.map((c) => c.text).join(' ')).toContain('ZETA-8814');
  });

  it('preserves chat retrieval over a Cloudinary-backed document', async () => {
    const upload = await uploadPdf(h.app, h.token, LINES, 'chat-brief.pdf');
    const id = upload.body.document.id as string;

    const chat = await request(h.app)
      .post('/api/chat')
      .set(auth(h.token))
      .send({ question: 'What is the verification beacon?', documentIds: [id] })
      .expect(200);

    const citations = chat.body.citations as Array<{ documentId: string; snippet: string }>;
    expect(citations.length).toBeGreaterThan(0);
    expect(citations.some((c) => c.documentId === id)).toBe(true);
    expect(citations.map((c) => c.snippet).join(' ')).toContain('ORION-4492');
  });

  it('deletes the document, its chunks and its Cloudinary asset', async () => {
    const upload = await uploadPdf(h.app, h.token, LINES, 'delete-brief.pdf');
    const id = upload.body.document.id as string;
    const publicId = upload.body.document.cloudinaryPublicId as string;

    await request(h.app).delete(`/api/documents/${id}`).set(auth(h.token)).expect(204);

    expect(await h.store.listChunks(id, { limit: 100 })).toHaveLength(0);
    expect(await h.store.getDocument(id, h.kbId)).toBeNull();
    expect(cloudinaryMock.destroys).toEqual([
      { publicId, resourceType: 'raw', type: 'authenticated' },
    ]);
  });

  it('returns a clean 503 and creates no document when the Cloudinary upload fails', async () => {
    cloudinaryMock.uploadImpl = async () => {
      throw new Error('Cloudinary credentials leaked: secret-abc');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await uploadPdf(h.app, h.token, LINES, 'broken-upload.pdf');

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('secret-abc');
    expect(await h.store.listDocuments(h.kbId)).toHaveLength(0);
    spy.mockRestore();
  });

  it('returns a clean 503 on a failed Cloudinary download without touching existing chunks', async () => {
    const upload = await uploadPdf(h.app, h.token, LINES, 'missing-asset.pdf');
    const id = upload.body.document.id as string;
    const chunksBefore = await h.store.listChunks(id, { limit: 100 });
    downloadStatus = 404;

    const res = await request(h.app)
      .post(`/api/documents/${id}/reindex`)
      .set(auth(h.token))
      .send({ reprocess: true });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('api.cloudinary.example');
    expect((await h.store.listChunks(id, { limit: 100 })).map((c) => c.text)).toEqual(
      chunksBefore.map((c) => c.text),
    );
  });

  it('handles a network error while downloading the original PDF', async () => {
    const upload = await uploadPdf(h.app, h.token, LINES, 'network-error.pdf');
    const id = upload.body.document.id as string;
    downloadShouldThrow = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(h.app)
      .post(`/api/documents/${id}/reindex`)
      .set(auth(h.token))
      .send({ reprocess: true });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('still deletes the document when Cloudinary destroy fails', async () => {
    const upload = await uploadPdf(h.app, h.token, LINES, 'destroy-error.pdf');
    const id = upload.body.document.id as string;
    cloudinaryMock.destroyImpl = async () => {
      throw new Error('network down');
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await request(h.app).delete(`/api/documents/${id}`).set(auth(h.token)).expect(204);
    expect(await h.store.getDocument(id, h.kbId)).toBeNull();
    expect(await h.store.listChunks(id, { limit: 100 })).toHaveLength(0);
  });

  it('supports re-embedding without contacting Cloudinary', async () => {
    const upload = await uploadPdf(h.app, h.token, LINES, 'reembed.pdf');
    const id = upload.body.document.id as string;
    const chunksBefore = await h.store.listChunks(id, { limit: 100 });

    const res = await request(h.app)
      .post(`/api/documents/${id}/reindex`)
      .set(auth(h.token))
      .send({})
      .expect(200);

    expect(res.body.updated).toBe(chunksBefore.length);
    expect(cloudinaryMock.urls).toHaveLength(0);
    expect(fetchCalls).toHaveLength(0);
  });
});

describe('Vercel serverless compatibility', () => {
  it('refuses PDF uploads on Vercel when Cloudinary credentials are missing', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.resetModules();
    const freshStorage = await import('../src/services/pdfStorage.js');

    await expect(freshStorage.storePdf(makePdf(LINES), 'vercel.pdf')).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
    vi.resetModules();
  });

  it('never exposes Cloudinary credentials or SDK imports to the client source', async () => {
    const clientDir = path.resolve(SERVER_ROOT, '../client/src');
    const files: string[] = [];
    const walk = async (dir: string) => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) files.push(full);
      }
    };
    await walk(clientDir);
    for (const file of files) {
      const text = await fs.readFile(file, 'utf8');
      expect(text).not.toMatch(/CLOUDINARY_API_SECRET|cloudinary\.com|from ['"]cloudinary['"]/);
    }
  });

  it('routes document requests without reading directly from the local filesystem', async () => {
    const routeSource = await fs.readFile(
      path.resolve(SERVER_ROOT, 'src/routes/documents.ts'),
      'utf8',
    );
    expect(routeSource).not.toMatch(/fs\.readFile|fs\.writeFile|persistUpload|deleteUpload/);
  });
});
