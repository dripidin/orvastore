/**
 * Pure upload math shared by the dashboard dropzone and the chunked upload route.
 * No browser, network, or filesystem access — safe to unit test with tsx.
 */

export const DEFAULT_CHUNK_SIZE = 256 * 1024;
export const MAX_CHUNK_SIZE = 1024 * 1024;

export const UPLOAD_CONNECTION_LOST = "Upload failed - Connection lost";
export const RELEASE_TO_UPLOAD = "Release to upload";
export const UPLOADED_JUST_NOW = "Uploaded just now";

export interface UploadProgressInput {
  totalBytes: number;
  acknowledgedBytes: number;
  inFlightBytes: number;
  lengthComputable: boolean;
  serverComplete: boolean;
  bytesPerSecond: number | null;
}

export interface UploadProgressSnapshot {
  /** False until the browser or the server has reported real bytes. Never a fake 100. */
  showDeterminate: boolean;
  /** 0–99 while the server has not confirmed completion, 100 only when it has. */
  percent: number;
  remainingBytes: number;
  remainingMs: number | null;
  speedMbPerSec: number | null;
}

export interface ChunkSessionCursor {
  receivedBytes: number;
  totalBytes: number;
}

export type ChunkApplyResult =
  | {
      ok: true;
      receivedBytes: number;
      writeAt: number;
      freshByteLength: number;
      overlap: number;
    }
  | { ok: false; reason: "gap" | "overflow" | "empty"; receivedBytes: number };

export interface QueueLane {
  id: string;
  acknowledgedBytes: number;
  inFlightBytes: number;
  status: "preparing" | "uploading" | "failed" | "done";
  errorMessage: string | null;
  serverComplete: boolean;
}

export interface ByteSample {
  atMs: number;
  bytes: number;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** Byte the next request must start at. A retry uses the saved offset, never zero unless nothing was stored. */
export function resumeStartByte(acknowledgedBytes: number): number {
  if (!Number.isFinite(acknowledgedBytes) || acknowledgedBytes <= 0) return 0;
  return Math.floor(acknowledgedBytes);
}

/** Next slice of a file. `start` is the last acknowledged byte, not the beginning of the file. */
export function nextChunkSlice(
  totalBytes: number,
  acknowledgedBytes: number,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
): { start: number; endExclusive: number } | null {
  const total = Math.floor(totalBytes);
  if (!Number.isFinite(total) || total <= 0) return null;
  const start = Math.min(resumeStartByte(acknowledgedBytes), total);
  if (start >= total) return null;
  const size = Math.min(MAX_CHUNK_SIZE, Math.max(1, Math.floor(chunkSize) || DEFAULT_CHUNK_SIZE));
  return { start, endExclusive: Math.min(total, start + size) };
}

/**
 * Apply one received chunk onto a saved cursor.
 * Overlap (a retried chunk) writes only the bytes past `receivedBytes`.
 * A gap is rejected so the client must resume at the saved offset.
 * The input cursor is not mutated.
 */
export function applyReceivedChunk(
  session: ChunkSessionCursor,
  chunk: { start: number; byteLength: number },
): ChunkApplyResult {
  const received = resumeStartByte(session.receivedBytes);
  const total = Number.isFinite(session.totalBytes) ? Math.max(0, Math.floor(session.totalBytes)) : 0;
  const start = Math.floor(chunk.start);
  const byteLength = Math.floor(chunk.byteLength);
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(byteLength) || byteLength <= 0) {
    return { ok: false, reason: "empty", receivedBytes: received };
  }
  if (start > received) return { ok: false, reason: "gap", receivedBytes: received };
  const end = start + byteLength;
  if (end > total) return { ok: false, reason: "overflow", receivedBytes: received };
  const overlap = received - start;
  const freshByteLength = byteLength - overlap;
  return {
    ok: true,
    receivedBytes: received + freshByteLength,
    writeAt: received,
    freshByteLength,
    overlap,
  };
}

export function parseContentRange(
  header: string | null | undefined,
): { start: number; endInclusive: number; total: number } | null {
  if (!header) return null;
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const endInclusive = Number(match[2]);
  const total = Number(match[3]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(endInclusive) || !Number.isSafeInteger(total)) {
    return null;
  }
  if (total <= 0 || start < 0 || endInclusive < start || endInclusive >= total) return null;
  return { start, endInclusive, total };
}

export function contentRangeHeader(start: number, endExclusive: number, total: number): string {
  return `bytes ${start}-${endExclusive - 1}/${total}`;
}

export function bytesPerSecondFromSamples(
  samples: readonly ByteSample[],
  nowMs: number,
  windowMs = 4000,
): number | null {
  if (samples.length < 2) return null;
  const recent = samples.filter((sample) => nowMs - sample.atMs <= windowMs);
  const window = recent.length >= 2 ? recent : samples.slice(-2);
  const first = window[0];
  const last = window[window.length - 1];
  if (!first || !last) return null;
  const elapsed = last.atMs - first.atMs;
  const delta = last.bytes - first.bytes;
  if (elapsed <= 0 || delta <= 0) return null;
  return (delta / elapsed) * 1000;
}

export function computeUploadProgress(input: UploadProgressInput): UploadProgressSnapshot {
  const total = Number.isFinite(input.totalBytes) ? Math.max(0, Math.floor(input.totalBytes)) : 0;
  const acknowledged = clampInt(input.acknowledgedBytes, 0, total > 0 ? total : 0);
  const speed =
    input.bytesPerSecond != null && Number.isFinite(input.bytesPerSecond) && input.bytesPerSecond > 0
      ? input.bytesPerSecond
      : null;
  const speedMbPerSec = speed != null ? speed / (1024 * 1024) : null;

  if (total <= 0) {
    return { showDeterminate: false, percent: 0, remainingBytes: 0, remainingMs: null, speedMbPerSec };
  }

  if (input.serverComplete) {
    return { showDeterminate: true, percent: 100, remainingBytes: 0, remainingMs: 0, speedMbPerSec };
  }

  const bytesKnown = input.lengthComputable || acknowledged > 0;
  if (!bytesKnown) {
    return { showDeterminate: false, percent: 0, remainingBytes: total, remainingMs: null, speedMbPerSec: null };
  }

  const inFlight = input.lengthComputable ? Math.max(0, Math.floor(input.inFlightBytes) || 0) : 0;
  let displayBytes = Math.min(total, acknowledged + inFlight);
  if (displayBytes >= total) displayBytes = Math.max(0, total - 1);

  const percent = Math.min(99, Math.floor((displayBytes / total) * 100));
  const remainingBytes = Math.max(0, total - displayBytes);
  const remainingMs = speed != null ? Math.ceil((remainingBytes / speed) * 1000) : null;
  return { showDeterminate: true, percent, remainingBytes, remainingMs, speedMbPerSec };
}

export function formatRemainingLabel(remainingMs: number | null): string | null {
  if (remainingMs == null || !Number.isFinite(remainingMs)) return null;
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  if (seconds < 60) return `${seconds}s left`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}m ${rest}s left`;
}

export function formatSpeedLabel(bytesPerSecond: number | null): string | null {
  if (bytesPerSecond == null || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return null;
  const mb = bytesPerSecond / (1024 * 1024);
  const rounded = mb >= 10 ? mb.toFixed(1) : mb.toFixed(2);
  return `${rounded} MB/s`;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Mark one lane failed and leave every other lane as the same object.
 * A failure must not cancel, reset, or rewrite the rest of the queue.
 */
export function failUploadLane<T extends QueueLane>(lanes: readonly T[], id: string, errorMessage: string): T[] {
  return lanes.map((lane) => {
    if (lane.id !== id) return lane;
    return {
      ...lane,
      status: "failed",
      errorMessage,
      serverComplete: false,
      inFlightBytes: 0,
    };
  });
}
