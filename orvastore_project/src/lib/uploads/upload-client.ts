"use client";

import { orvaFetch } from "@/lib/orva-api";
import {
  type ByteSample,
  bytesPerSecondFromSamples,
  contentRangeHeader,
  DEFAULT_CHUNK_SIZE,
  nextChunkSlice,
  resumeStartByte,
  UPLOAD_CONNECTION_LOST,
} from "@/lib/uploads/upload-progress";

export type UploadClientTarget = "media" | "product" | "logo" | "blob";

export class UploadTransportError extends Error {
  receivedBytes: number | null;

  constructor(receivedBytes: number | null = null) {
    super(UPLOAD_CONNECTION_LOST);
    this.name = "UploadTransportError";
    this.receivedBytes = receivedBytes;
  }
}

export class UploadRejectedError extends Error {
  receivedBytes: number | null;

  constructor(message: string, receivedBytes: number | null = null) {
    super(message);
    this.name = "UploadRejectedError";
    this.receivedBytes = receivedBytes;
  }
}

export interface UploadProgressEvent {
  acknowledgedBytes: number;
  inFlightBytes: number;
  lengthComputable: boolean;
  bytesPerSecond: number | null;
  serverComplete: boolean;
}

export interface UploadFinished {
  uploadId: string;
  url: string | null;
  receivedBytes: number;
  sizeBytes: number;
}

interface ChunkBody {
  success?: boolean;
  error?: string;
  receivedBytes?: number;
  totalBytes?: number;
  complete?: boolean;
  url?: string | null;
}

function applyDemoHeader(xhr: XMLHttpRequest) {
  try {
    if (window.localStorage.getItem("orva_demo_session_active") === "true") {
      xhr.setRequestHeader("x-orva-demo-session", "1");
    }
  } catch {
    // Ignore storage access errors.
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

async function readChunkBody(response: Response): Promise<ChunkBody | null> {
  return (await response.json().catch(() => null)) as ChunkBody | null;
}

export async function fetchUploadStatus(uploadId: string): Promise<ChunkBody | null> {
  const response = await orvaFetch(`/api/uploads?id=${encodeURIComponent(uploadId)}`, { method: "GET" });
  if (response.status === 404) return null;
  const body = await readChunkBody(response);
  if (response.status === 401) {
    throw new UploadRejectedError(body?.error ?? "انتهت جلسة الإدارة. سجّل الدخول مجددًا.");
  }
  if (!response.ok || !body) throw new UploadTransportError();
  return body;
}

export async function deleteUploadSession(uploadId: string): Promise<void> {
  await orvaFetch(`/api/uploads?id=${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(() => undefined);
}

interface SendArgs {
  file: File;
  uploadId: string;
  target: UploadClientTarget;
  folder?: "products" | "branding";
  signal: AbortSignal;
  action?: "finalize";
  start?: number;
  endExclusive?: number;
  onUploadProgress?: (loaded: number, lengthComputable: boolean) => void;
}

function sendChunk(args: SendArgs): Promise<ChunkBody> {
  return new Promise((resolve, reject) => {
    if (args.signal.aborted) {
      reject(new DOMException("aborted", "AbortError"));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/uploads");
    xhr.withCredentials = true;
    xhr.setRequestHeader("X-Upload-Id", args.uploadId);
    xhr.setRequestHeader("X-Upload-Target", args.target);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(args.file.name || "file"));
    xhr.setRequestHeader("X-File-Type", args.file.type || "application/octet-stream");
    xhr.setRequestHeader("X-Requested-With", "XMLHttpRequest");
    if (args.folder) xhr.setRequestHeader("X-Upload-Folder", args.folder);
    applyDemoHeader(xhr);

    const total = args.file.size;
    let body: Blob | null = null;
    if (args.action === "finalize") {
      xhr.setRequestHeader("X-Upload-Action", "finalize");
    } else if (args.start != null && args.endExclusive != null) {
      xhr.setRequestHeader("Content-Range", contentRangeHeader(args.start, args.endExclusive, total));
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      body = args.file.slice(args.start, args.endExclusive);
    }

    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const onAbort = () => xhr.abort();
    args.signal.addEventListener("abort", onAbort, { once: true });

    xhr.upload.onprogress = (event) => {
      args.onUploadProgress?.(event.lengthComputable ? event.loaded : 0, event.lengthComputable);
    };
    xhr.onerror = () => finish(() => reject(new UploadTransportError()));
    xhr.onabort = () => finish(() => reject(new DOMException("aborted", "AbortError")));
    xhr.onload = () => {
      finish(() => {
        let parsed: ChunkBody | null = null;
        try {
          parsed = xhr.responseText ? (JSON.parse(xhr.responseText) as ChunkBody) : null;
        } catch {
          parsed = null;
        }
        if (xhr.status === 401) {
          reject(new UploadRejectedError(parsed?.error ?? "انتهت جلسة الإدارة. سجّل الدخول مجددًا."));
          return;
        }
        if (xhr.status === 409 && parsed && typeof parsed.receivedBytes === "number") {
          resolve(parsed);
          return;
        }
        const savedBytes = typeof parsed?.receivedBytes === "number" ? parsed.receivedBytes : null;
        if (xhr.status === 413 || xhr.status === 400) {
          reject(new UploadRejectedError(parsed?.error ?? "تعذر قبول الملف.", savedBytes));
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed?.success) {
          resolve(parsed);
          return;
        }
        if (xhr.status >= 500 || xhr.status === 0) {
          reject(new UploadTransportError(savedBytes));
          return;
        }
        reject(new UploadRejectedError(parsed?.error ?? UPLOAD_CONNECTION_LOST, savedBytes));
      });
    };

    xhr.send(args.action === "finalize" ? null : body);
  });
}

export async function uploadFileWithResume(args: {
  file: File;
  uploadId: string;
  acknowledgedBytes: number;
  target: UploadClientTarget;
  folder?: "products" | "branding";
  signal: AbortSignal;
  onProgress: (event: UploadProgressEvent) => void;
}): Promise<UploadFinished> {
  const samples: ByteSample[] = [];
  const report = (event: UploadProgressEvent) => {
    args.onProgress(event);
  };

  let remote: ChunkBody | null = null;
  try {
    remote = await fetchUploadStatus(args.uploadId);
  } catch (err) {
    if (isAbortError(err) || err instanceof UploadRejectedError) throw err;
    if (args.acknowledgedBytes > 0) throw new UploadTransportError();
    remote = null;
  }

  if (remote?.complete) {
    report({
      acknowledgedBytes: remote.totalBytes ?? args.file.size,
      inFlightBytes: 0,
      lengthComputable: true,
      bytesPerSecond: null,
      serverComplete: true,
    });
    return {
      uploadId: args.uploadId,
      url: remote.url ?? null,
      receivedBytes: remote.totalBytes ?? args.file.size,
      sizeBytes: args.file.size,
    };
  }

  if (!remote && args.acknowledgedBytes > 0) {
    throw new UploadTransportError();
  }

  let offset = resumeStartByte(remote?.receivedBytes ?? args.acknowledgedBytes);
  const total = args.file.size;

  const noteProgress = (
    acknowledgedBytes: number,
    inFlightBytes: number,
    lengthComputable: boolean,
    serverComplete: boolean,
  ) => {
    const now = Date.now();
    samples.push({ atMs: now, bytes: acknowledgedBytes + (lengthComputable ? inFlightBytes : 0) });
    report({
      acknowledgedBytes,
      inFlightBytes,
      lengthComputable,
      bytesPerSecond: bytesPerSecondFromSamples(samples, now),
      serverComplete,
    });
  };

  while (offset < total) {
    if (args.signal.aborted) throw new DOMException("aborted", "AbortError");
    const slice = nextChunkSlice(total, offset, DEFAULT_CHUNK_SIZE);
    if (!slice) break;
    const before = offset;
    let result: ChunkBody;
    try {
      result = await sendChunk({
        file: args.file,
        uploadId: args.uploadId,
        target: args.target,
        folder: args.folder,
        signal: args.signal,
        start: slice.start,
        endExclusive: slice.endExclusive,
        onUploadProgress: (loaded, lengthComputable) => {
          noteProgress(before, loaded, lengthComputable, false);
        },
      });
    } catch (err) {
      const saved =
        err instanceof UploadTransportError || err instanceof UploadRejectedError ? err.receivedBytes : null;
      if (typeof saved === "number" && saved !== before) {
        offset = saved;
        noteProgress(offset, 0, true, false);
      }
      if (isAbortError(err) || err instanceof UploadRejectedError) throw err;
      throw err instanceof UploadTransportError ? err : new UploadTransportError();
    }

    if (typeof result.receivedBytes === "number") offset = result.receivedBytes;
    const complete = result.complete === true;
    noteProgress(offset, 0, true, complete);
    if (complete) {
      return { uploadId: args.uploadId, url: result.url ?? null, receivedBytes: offset, sizeBytes: total };
    }
    if (offset === before) throw new UploadTransportError();
  }

  let finalized: ChunkBody;
  try {
    finalized = await sendChunk({
      file: args.file,
      uploadId: args.uploadId,
      target: args.target,
      folder: args.folder,
      signal: args.signal,
      action: "finalize",
    });
  } catch (err) {
    if (isAbortError(err) || err instanceof UploadRejectedError) throw err;
    throw new UploadTransportError();
  }
  if (!finalized.complete) throw new UploadTransportError();
  noteProgress(finalized.receivedBytes ?? total, 0, true, true);
  return {
    uploadId: args.uploadId,
    url: finalized.url ?? null,
    receivedBytes: finalized.receivedBytes ?? total,
    sizeBytes: total,
  };
}
