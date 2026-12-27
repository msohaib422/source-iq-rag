/**
 * Persistent storage for original PDF files.
 *
 * On Vercel (and whenever Cloudinary credentials are configured) PDFs are
 * uploaded as `raw` / `authenticated` Cloudinary assets under
 * `sourceiq/documents/`. That keeps the exact original bytes in durable object
 * storage without ever publishing them on a CDN: reprocessing mints a
 * short-lived signed download URL and fetches the bytes server-side.
 *
 * When no Cloudinary credentials are configured, local development falls back
 * to the existing `UPLOAD_DIR` filesystem behaviour. Legacy documents keep
 * working through their stored `storagePath`.
 *
 * All Cloudinary credentials live in server-side environment variables; no
 * signed URL or secret is ever returned to the browser.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { v2 as cloudinary, type DeliveryType, type ResourceType } from 'cloudinary';
import { env, isCloudinaryConfigured, isServerless, type Env } from '../config/env.js';
import type { DocumentRecord, PdfStorageBackend } from '../types/domain.js';
import { badRequest, serviceUnavailable, tooLarge } from '../utils/errors.js';

export const CLOUDINARY_RESOURCE_TYPE = 'raw' as const;
export const CLOUDINARY_DELIVERY_TYPE = 'authenticated' as const;
export const CLOUDINARY_FORMAT = 'pdf' as const;

const CLOUDINARY_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 30_000;

/** Fields persisted on a Document to locate its original PDF. */
export interface StoredPdf {
  storageBackend: PdfStorageBackend;
  storagePath: string | null;
  cloudinaryPublicId: string | null;
  cloudinaryResourceType: string | null;
  cloudinaryDeliveryType: string | null;
  cloudinaryFormat: string | null;
}

export type PdfAssetRef = Pick<
  DocumentRecord,
  | 'storageBackend'
  | 'storagePath'
  | 'cloudinaryPublicId'
  | 'cloudinaryResourceType'
  | 'cloudinaryDeliveryType'
  | 'cloudinaryFormat'
>;

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/** Injectable Cloudinary operations, used by tests to mock all network calls. */
export interface CloudinaryAdapter {
  uploadPdf(params: { buffer: Buffer; publicId: string }): Promise<{ publicId: string }>;
  privateDownloadUrl(params: {
    publicId: string;
    format: string;
    type: string;
    expiresAt: number;
  }): string;
  destroyPdf(params: {
    publicId: string;
    resourceType: string;
    type: string;
  }): Promise<{ result: string }>;
}

export interface PdfStorageDeps {
  config?: Env;
  adapter?: CloudinaryAdapter;
  fetchImpl?: typeof fetch;
}

export function cloudinaryCredentials(e: Env = env): CloudinaryCredentials | null {
  if (!isCloudinaryConfigured(e)) return null;
  return {
    cloudName: e.CLOUDINARY_CLOUD_NAME!.trim(),
    apiKey: e.CLOUDINARY_API_KEY!.trim(),
    apiSecret: e.CLOUDINARY_API_SECRET!.trim(),
  };
}

/** Choose the backend for a new upload. On Vercel, persistent storage is mandatory. */
export function resolvePdfBackend(e: Env = env): PdfStorageBackend {
  if (isCloudinaryConfigured(e)) return 'cloudinary';
  if (isServerless) {
    throw serviceUnavailable(
      'Persistent PDF storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.',
    );
  }
  return 'local';
}

let testAdapter: CloudinaryAdapter | null = null;

/** Test seam: inject a mock Cloudinary adapter without touching real credentials. */
export function setCloudinaryAdapterForTests(adapter: CloudinaryAdapter | null): void {
  testAdapter = adapter;
}

let realAdapter: CloudinaryAdapter | null = null;
let realAdapterKey = '';

function getCloudinaryAdapter(e: Env): CloudinaryAdapter {
  if (testAdapter) return testAdapter;
  const credentials = cloudinaryCredentials(e);
  if (!credentials) {
    throw serviceUnavailable('Cloudinary PDF storage is not configured on the server.');
  }
  const key = `${credentials.cloudName}:${credentials.apiKey}`;
  if (!realAdapter || realAdapterKey !== key) {
    cloudinary.config({
      cloud_name: credentials.cloudName,
      api_key: credentials.apiKey,
      api_secret: credentials.apiSecret,
      secure: true,
    });
    realAdapter = createCloudinaryAdapter();
    realAdapterKey = key;
  }
  return realAdapter;
}

function createCloudinaryAdapter(): CloudinaryAdapter {
  return {
    async uploadPdf({ buffer, publicId }) {
      const result = await cloudinary.uploader.upload(buffer, {
        filename: 'document.pdf',
        resource_type: CLOUDINARY_RESOURCE_TYPE,
        type: CLOUDINARY_DELIVERY_TYPE,
        public_id: publicId,
        allowed_formats: [CLOUDINARY_FORMAT],
        overwrite: false,
        timeout: CLOUDINARY_TIMEOUT_MS,
      });
      if (!result?.public_id) throw new Error('Cloudinary upload returned no public_id.');
      return { publicId: result.public_id };
    },
    privateDownloadUrl({ publicId, format, type, expiresAt }) {
      return cloudinary.utils.private_download_url(publicId, format, {
        resource_type: CLOUDINARY_RESOURCE_TYPE,
        type: type as DeliveryType,
        expires_at: expiresAt,
      });
    },
    async destroyPdf({ publicId, resourceType, type }) {
      const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType as ResourceType,
        type: type as DeliveryType,
        invalidate: true,
      });
      return { result: String(result?.result ?? '') };
    },
  };
}

function normalizeFolder(folder: string): string {
  return folder.replace(/^\/+|\/+$/g, '').trim() || 'sourceiq/documents';
}

/** Persist an original PDF and return the metadata to store on the document. */
export async function storePdf(
  buffer: Buffer,
  originalName: string,
  deps: PdfStorageDeps = {},
): Promise<StoredPdf> {
  const config = deps.config ?? env;
  const backend = resolvePdfBackend(config);

  if (backend === 'cloudinary') {
    const maxBytes = config.CLOUDINARY_MAX_UPLOAD_MB * 1024 * 1024;
    if (buffer.length > maxBytes) {
      throw tooLarge(
        `File is too large for Cloudinary PDF storage. Maximum size is ${config.CLOUDINARY_MAX_UPLOAD_MB} MB.`,
      );
    }
    const publicId = `${normalizeFolder(config.CLOUDINARY_FOLDER)}/${randomUUID()}.${CLOUDINARY_FORMAT}`;
    try {
      const uploaded = await getCloudinaryAdapter(config).uploadPdf({ buffer, publicId });
      return {
        storageBackend: 'cloudinary',
        storagePath: null,
        cloudinaryPublicId: uploaded.publicId,
        cloudinaryResourceType: CLOUDINARY_RESOURCE_TYPE,
        cloudinaryDeliveryType: CLOUDINARY_DELIVERY_TYPE,
        cloudinaryFormat: CLOUDINARY_FORMAT,
      };
    } catch (err) {
      // Never leak credentials, signed URLs or provider internals to the client.
      console.error('[cloudinary] PDF upload failed:', err);
      throw serviceUnavailable('The PDF could not be stored right now. Please try again shortly.');
    }
  }

  // Local development fallback (and legacy behaviour).
  await fs.mkdir(config.UPLOAD_DIR, { recursive: true });
  // Never trust the client filename on disk - generate our own and keep the
  // original only as metadata.
  const storagePath = path.join(config.UPLOAD_DIR, `${randomUUID()}.pdf`);
  await fs.writeFile(storagePath, buffer);
  return {
    storageBackend: 'local',
    storagePath,
    cloudinaryPublicId: null,
    cloudinaryResourceType: null,
    cloudinaryDeliveryType: null,
    cloudinaryFormat: null,
  };
}

function isCloudinaryPdf(ref: PdfAssetRef): boolean {
  return ref.storageBackend === 'cloudinary' || Boolean(ref.cloudinaryPublicId);
}

/** Retrieve the original PDF bytes from Cloudinary or the legacy local path. */
export async function loadPdf(ref: PdfAssetRef, deps: PdfStorageDeps = {}): Promise<Buffer> {
  const config = deps.config ?? env;

  if (isCloudinaryPdf(ref)) {
    const publicId = ref.cloudinaryPublicId;
    const format = ref.cloudinaryFormat ?? CLOUDINARY_FORMAT;
    const deliveryType = ref.cloudinaryDeliveryType ?? CLOUDINARY_DELIVERY_TYPE;
    if (!publicId) throw badRequest('This document has no stored file to reprocess.');
    if (!cloudinaryCredentials(config)) {
      throw serviceUnavailable('Cloudinary PDF storage is not configured on the server.');
    }

    let url: string;
    try {
      const expiresAt = Math.floor(Date.now() / 1000) + config.CLOUDINARY_DOWNLOAD_URL_TTL_SECONDS;
      url = getCloudinaryAdapter(config).privateDownloadUrl({
        publicId,
        format,
        type: deliveryType,
        expiresAt,
      });
    } catch (err) {
      console.error('[cloudinary] Failed to sign PDF download URL:', err);
      throw serviceUnavailable('The original PDF could not be retrieved right now.');
    }

    try {
      const response = await (deps.fetchImpl ?? fetch)(url, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw serviceUnavailable('The original PDF is no longer available in Cloudinary.');
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length === 0) {
        throw serviceUnavailable('The original PDF in Cloudinary is empty.');
      }
      return bytes;
    } catch (err) {
      if (err instanceof Error && err.name === 'AppError') throw err;
      console.error('[cloudinary] Failed to download PDF:', err);
      throw serviceUnavailable('The original PDF could not be retrieved right now.');
    }
  }

  if (!ref.storagePath) throw badRequest('This document has no stored file to reprocess.');
  try {
    return await fs.readFile(ref.storagePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw badRequest(
        'The original PDF is no longer available on this serverless instance; use re-embedding instead.',
      );
    }
    throw err;
  }
}

/** Best-effort removal of a legacy local PDF, confined to UPLOAD_DIR. */
export async function deleteLocalUpload(storagePath: string | null, e: Env = env): Promise<void> {
  if (!storagePath) return;
  const resolved = path.resolve(storagePath);
  const uploadsRoot = path.resolve(e.UPLOAD_DIR);
  if (!resolved.startsWith(uploadsRoot)) return; // never delete outside the upload dir
  try {
    await fs.rm(resolved, { force: true });
  } catch (err) {
    console.warn('[uploads] Failed to remove local PDF:', err);
  }
}

/** Delete the Cloudinary asset (or legacy local file) for a permanently deleted document. */
export async function deletePdf(ref: PdfAssetRef, deps: PdfStorageDeps = {}): Promise<void> {
  const config = deps.config ?? env;

  if (isCloudinaryPdf(ref)) {
    const publicId = ref.cloudinaryPublicId;
    if (!publicId) return;
    if (!cloudinaryCredentials(config)) {
      console.warn('[cloudinary] Cannot delete PDF asset: Cloudinary is not configured.');
      return;
    }
    try {
      const { result } = await getCloudinaryAdapter(config).destroyPdf({
        publicId,
        resourceType: ref.cloudinaryResourceType ?? CLOUDINARY_RESOURCE_TYPE,
        type: ref.cloudinaryDeliveryType ?? CLOUDINARY_DELIVERY_TYPE,
      });
      if (result !== 'not found' && result !== 'ok') {
        console.warn(`[cloudinary] Unexpected destroy result for ${publicId}: ${result}`);
      }
    } catch (err) {
      // The Mongo document + chunks are already deleted; log the orphaned asset
      // instead of turning a successful deletion into a 500.
      console.error('[cloudinary] Failed to delete PDF asset:', err);
    }
    return;
  }

  await deleteLocalUpload(ref.storagePath, config);
}
