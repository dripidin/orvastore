/**
 * Server-side upload sessions. The received byte offset is stored on disk for each
 * upload id until the upload is finalized or explicitly removed, so a retry can resume.
 */

import { applyReceivedChunk } from "@/lib/uploads/upload-progress";

import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type UploadTarget = "media" | "product" | "logo" | "blob";

export interface UploadSessionMeta {
  uploadId: string;
  totalBytes: number;
  receivedBytes: number;
  fileName: string;
  mimeType: string;
  target: UploadTarget;
  folder: "products" | "branding";
  complete: boolean;
  url: string | null;
  provider: string | null;
  createdAt: string;
}

const UPLOAD_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPLOAD_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
let lastCleanupAtMs = 0;

const locks = new Map<string, Promise<unknown>>();

export async function sweepExpiredUploadSessions(maxAgeMs = UPLOAD_SESSION_TTL_MS): Promise<void> {
  const base = rootDir();
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(base, { withFileTypes: true });
  } catch {
    return;
  }
  const cutoff = Date.now() - maxAgeMs;
  for (const entry of entries) {
    if (!entry.isDirectory() || !UPLOAD_ID_RE.test(entry.name)) continue;
    const id = entry.name.toLowerCase();
    const dir = path.join(base, id);
    try {
      const mtimeMs = await fsp
        .stat(path.join(dir, "meta.json"))
        .then((s) => s.mtimeMs)
        .catch(() => fsp.stat(dir).then((s) => s.mtimeMs));
      if (mtimeMs < cutoff) {
        await fsp.rm(dir, { recursive: true, force: true });
        locks.delete(id);
      }
    } catch {
      // Ignore vanished or inaccessible session directories
    }
  }
}

function maybeTriggerCleanup(): void {
  const now = Date.now();
  if (now - lastCleanupAtMs < CLEANUP_INTERVAL_MS) return;
  lastCleanupAtMs = now;
  void sweepExpiredUploadSessions().catch(() => undefined);
}

export type ChunkConflictReason = "gap" | "overflow" | "empty" | "size" | "mismatch" | "type";

export class ChunkConflictError extends Error {
  readonly receivedBytes: number;
  readonly reason: ChunkConflictReason;

  constructor(reason: ChunkConflictReason, receivedBytes: number, message?: string) {
    super(message ?? reason);
    this.name = "ChunkConflictError";
    this.reason = reason;
    this.receivedBytes = receivedBytes;
  }
}

export function assertUploadId(uploadId: string): string {
  const clean = String(uploadId || "")
    .trim()
    .toLowerCase();
  if (!UPLOAD_ID_RE.test(clean)) {
    throw new ChunkConflictError("type", 0, "Invalid upload id");
  }
  return clean;
}

export function sanitizeUploadFileName(raw: string): string {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const base = decoded.replace(/\\/g, "/").split("/").pop() || "file";
  let cleaned = "";
  for (const char of base) {
    const code = char.charCodeAt(0);
    if (code < 32 || char === "/" || char === "\\") continue;
    cleaned += char;
  }
  return cleaned.trim().slice(0, 160) || "file";
}

export function isSpreadsheetName(fileName: string): boolean {
  return /\.(xlsx|xls|csv)$/i.test(fileName);
}

function resolveUploadFolder(target: UploadTarget, folder: "products" | "branding"): "products" | "branding" {
  if (target === "logo") return "branding";
  if (target === "product") return "products";
  return folder;
}

function rootDir(): string {
  return path.join(os.tmpdir(), "orva-upload-sessions");
}

function sessionDir(uploadId: string): string {
  return path.join(rootDir(), assertUploadId(uploadId));
}

function metaPath(uploadId: string): string {
  return path.join(sessionDir(uploadId), "meta.json");
}

function dataPath(uploadId: string): string {
  return path.join(sessionDir(uploadId), "blob.bin");
}

function withUploadLock<T>(uploadId: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(uploadId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  locks.set(
    uploadId,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

async function writeMeta(meta: UploadSessionMeta): Promise<void> {
  const dir = sessionDir(meta.uploadId);
  await fsp.mkdir(dir, { recursive: true });
  const target = metaPath(meta.uploadId);
  const tmp = path.join(dir, "meta.json.tmp");
  await fsp.writeFile(tmp, JSON.stringify(meta), "utf8");
  await fsp.rename(tmp, target);
}

function parseMeta(raw: string, uploadId: string): UploadSessionMeta | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as Partial<UploadSessionMeta>;
    if (value.uploadId !== uploadId) return null;
    if (typeof value.totalBytes !== "number" || typeof value.receivedBytes !== "number") return null;
    return {
      uploadId,
      totalBytes: value.totalBytes,
      receivedBytes: value.receivedBytes,
      fileName: typeof value.fileName === "string" ? value.fileName : "file",
      mimeType: typeof value.mimeType === "string" ? value.mimeType : "application/octet-stream",
      target: value.target === "product" || value.target === "logo" || value.target === "blob" ? value.target : "media",
      folder: value.folder === "branding" ? "branding" : "products",
      complete: value.complete === true,
      url: typeof value.url === "string" ? value.url : null,
      provider: typeof value.provider === "string" ? value.provider : null,
      createdAt: typeof value.createdAt === "string" ? value.createdAt : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

export async function readSession(uploadId: string): Promise<UploadSessionMeta | null> {
  let id: string;
  try {
    id = assertUploadId(uploadId);
  } catch {
    return null;
  }
  try {
    const raw = await fsp.readFile(metaPath(id), "utf8");
    return parseMeta(raw, id);
  } catch {
    return null;
  }
}

export interface AcceptChunkInput {
  uploadId: string;
  totalBytes: number;
  start: number;
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  target: UploadTarget;
  folder: "products" | "branding";
  maxBytes: number;
}

export async function acceptChunk(input: AcceptChunkInput): Promise<UploadSessionMeta> {
  maybeTriggerCleanup();
  const uploadId = assertUploadId(input.uploadId);
  return withUploadLock(uploadId, async () => {
    if (!Number.isFinite(input.totalBytes) || input.totalBytes <= 0 || input.totalBytes > input.maxBytes) {
      throw new ChunkConflictError("size", 0, "File is larger than the allowed upload size.");
    }
    if (input.target === "blob" && !isSpreadsheetName(input.fileName)) {
      throw new ChunkConflictError("type", 0, "Only Excel or CSV files can be staged.");
    }

    let meta = await readSession(uploadId);
    if (!meta) {
      const dir = sessionDir(uploadId);
      await fsp.mkdir(dir, { recursive: true });
      const handle = await fsp.open(dataPath(uploadId), "w");
      await handle.close();
      meta = {
        uploadId,
        totalBytes: input.totalBytes,
        receivedBytes: 0,
        fileName: input.fileName,
        mimeType: input.mimeType || "application/octet-stream",
        target: input.target,
        folder: resolveUploadFolder(input.target, input.folder),
        complete: false,
        url: null,
        provider: null,
        createdAt: new Date().toISOString(),
      };
      await writeMeta(meta);
    } else if (meta.totalBytes !== input.totalBytes || meta.target !== input.target) {
      throw new ChunkConflictError("mismatch", meta.receivedBytes, "Upload session does not match this file.");
    }

    if (meta.complete) return meta;

    const applied = applyReceivedChunk(
      { receivedBytes: meta.receivedBytes, totalBytes: meta.totalBytes },
      { start: input.start, byteLength: input.bytes.length },
    );
    if (!applied.ok) {
      throw new ChunkConflictError(applied.reason, applied.receivedBytes);
    }
    if (applied.freshByteLength > 0) {
      const fresh = Buffer.from(input.bytes.subarray(input.bytes.length - applied.freshByteLength));
      const handle = await fsp.open(dataPath(uploadId), "r+");
      try {
        const { bytesWritten } = await handle.write(fresh, 0, fresh.length, applied.writeAt);
        if (bytesWritten !== fresh.length) {
          throw new Error("Upload session could not store the full chunk.");
        }
      } finally {
        await handle.close();
      }
      meta = { ...meta, receivedBytes: applied.receivedBytes };
      await writeMeta(meta);
    }
    return meta;
  });
}

export async function markSessionComplete(
  uploadId: string,
  url: string | null,
  provider: string | null,
): Promise<UploadSessionMeta | null> {
  const id = assertUploadId(uploadId);
  return withUploadLock(id, async () => {
    const meta = await readSession(id);
    if (!meta) return null;
    const next: UploadSessionMeta = {
      ...meta,
      complete: true,
      receivedBytes: meta.totalBytes,
      url,
      provider,
    };
    await writeMeta(next);
    if (next.target !== "blob") {
      await fsp.unlink(dataPath(id)).catch(() => undefined);
    }
    return next;
  });
}

export async function readSessionBytes(uploadId: string): Promise<Buffer | null> {
  const meta = await readSession(uploadId);
  if (!meta) return null;
  try {
    return await fsp.readFile(dataPath(meta.uploadId));
  } catch {
    return null;
  }
}

export async function readCompletedBlob(uploadId: string): Promise<{ meta: UploadSessionMeta; bytes: Buffer } | null> {
  const meta = await readSession(uploadId);
  if (!meta?.complete || meta.target !== "blob") return null;
  try {
    const bytes = await fsp.readFile(dataPath(meta.uploadId));
    if (bytes.length !== meta.totalBytes) return null;
    return { meta, bytes };
  } catch {
    return null;
  }
}

export async function deleteSession(uploadId: string): Promise<void> {
  let id: string;
  try {
    id = assertUploadId(uploadId);
  } catch {
    return;
  }
  await withUploadLock(id, async () => {
    await fsp.rm(sessionDir(id), { recursive: true, force: true });
    locks.delete(id);
  });
}

export function sessionExistsSync(uploadId: string): boolean {
  try {
    return fs.existsSync(metaPath(assertUploadId(uploadId)));
  } catch {
    return false;
  }
}
