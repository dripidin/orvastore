/**
 * Pure upload helper tests.
 *
 * Run from the project root:
 *   npx tsx --tsconfig tsconfig.json tests/uploads/upload-progress.test.ts
 */

import {
  applyReceivedChunk,
  bytesPerSecondFromSamples,
  computeUploadProgress,
  contentRangeHeader,
  failUploadLane,
  formatRemainingLabel,
  formatSpeedLabel,
  nextChunkSlice,
  parseContentRange,
  resumeStartByte,
  UPLOAD_CONNECTION_LOST,
} from "@/lib/uploads/upload-progress";

import assert from "node:assert/strict";

const MB = 1024 * 1024;

// Percent stays under 100 until the server confirms, even when the browser has sent the last bytes.
{
  const late = computeUploadProgress({
    totalBytes: 1_000_000,
    acknowledgedBytes: 900_000,
    inFlightBytes: 100_000,
    lengthComputable: true,
    serverComplete: false,
    bytesPerSecond: 250_000,
  });
  assert.equal(late.showDeterminate, true);
  assert.equal(late.percent, 99);
  assert.ok(late.remainingBytes > 0);
  assert.ok(late.remainingMs != null && late.remainingMs > 0);
}

{
  const done = computeUploadProgress({
    totalBytes: 1_000_000,
    acknowledgedBytes: 1_000_000,
    inFlightBytes: 0,
    lengthComputable: true,
    serverComplete: true,
    bytesPerSecond: 250_000,
  });
  assert.equal(done.percent, 100);
  assert.equal(done.remainingBytes, 0);
  assert.equal(done.remainingMs, 0);
}

// A tiny request that never reports length stays indeterminate. No fake jump to 100.
{
  const tiny = computeUploadProgress({
    totalBytes: 120,
    acknowledgedBytes: 0,
    inFlightBytes: 120,
    lengthComputable: false,
    serverComplete: false,
    bytesPerSecond: null,
  });
  assert.equal(tiny.showDeterminate, false);
  assert.equal(tiny.percent, 0);
  assert.equal(tiny.speedMbPerSec, null);
  assert.equal(formatSpeedLabel(null), null);
}

// Once the server has acknowledged bytes, the bar becomes determinate from that offset.
{
  const known = computeUploadProgress({
    totalBytes: 80,
    acknowledgedBytes: 40,
    inFlightBytes: 0,
    lengthComputable: false,
    serverComplete: false,
    bytesPerSecond: 40,
  });
  assert.equal(known.showDeterminate, true);
  assert.equal(known.percent, 50);
  assert.equal(known.remainingMs, 1000);
  assert.equal(formatRemainingLabel(known.remainingMs), "1s left");
}

// Remaining time and MB/s come from the measured byte rate.
{
  const totalBytes = 4 * MB;
  const acknowledgedBytes = 1 * MB;
  const bytesPerSecond = MB;
  const snap = computeUploadProgress({
    totalBytes,
    acknowledgedBytes,
    inFlightBytes: 0,
    lengthComputable: true,
    serverComplete: false,
    bytesPerSecond,
  });
  assert.equal(snap.remainingBytes, 3 * MB);
  assert.equal(snap.remainingMs, 3000);
  assert.equal(formatRemainingLabel(snap.remainingMs), "3s left");
  assert.equal(snap.speedMbPerSec, 1);
  assert.equal(formatSpeedLabel(bytesPerSecond), "1.00 MB/s");
  assert.equal(formatSpeedLabel(2 * MB), "2.00 MB/s");
  assert.equal(formatRemainingLabel(65_000), "1m 5s left");
  assert.equal(formatRemainingLabel(null), null);
}

{
  const samples = bytesPerSecondFromSamples(
    [
      { atMs: 0, bytes: 0 },
      { atMs: 1000, bytes: MB },
    ],
    1000,
  );
  assert.equal(samples, MB);
}

// Retry reads the saved offset. It does not start again at byte 0.
{
  const saved = 921_600;
  assert.equal(resumeStartByte(saved), saved);
  assert.notEqual(resumeStartByte(saved), 0);
  const slice = nextChunkSlice(1_000_000, saved, 256 * 1024);
  assert.ok(slice);
  assert.equal(slice.start, saved);
  assert.equal(slice.endExclusive, 1_000_000);

  const header = contentRangeHeader(slice.start, slice.endExclusive, 1_000_000);
  const parsed = parseContentRange(header);
  assert.equal(parsed?.start, saved);
  assert.equal(parsed && parsed.endInclusive - parsed.start + 1, 1_000_000 - saved);
}

// A retried chunk overlaps the saved prefix and only the new bytes are written, at the saved offset.
{
  const session = { receivedBytes: 500, totalBytes: 1000 };
  const first = applyReceivedChunk(session, { start: 500, byteLength: 100 });
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.equal(first.writeAt, 500);
    assert.equal(first.receivedBytes, 600);
    assert.equal(first.freshByteLength, 100);
  }
  assert.equal(session.receivedBytes, 500);

  const retry = applyReceivedChunk({ receivedBytes: 600, totalBytes: 1000 }, { start: 500, byteLength: 100 });
  assert.equal(retry.ok, true);
  if (retry.ok) {
    assert.equal(retry.writeAt, 600);
    assert.equal(retry.freshByteLength, 0);
    assert.equal(retry.receivedBytes, 600);
  }

  const overlap = applyReceivedChunk({ receivedBytes: 600, totalBytes: 1000 }, { start: 550, byteLength: 100 });
  assert.equal(overlap.ok, true);
  if (overlap.ok) {
    assert.equal(overlap.writeAt, 600);
    assert.equal(overlap.freshByteLength, 50);
    assert.equal(overlap.receivedBytes, 650);
  }

  const gap = applyReceivedChunk({ receivedBytes: 600, totalBytes: 1000 }, { start: 700, byteLength: 10 });
  assert.equal(gap.ok, false);
  if (!gap.ok) assert.equal(gap.reason, "gap");
  assert.equal(gap.receivedBytes, 600);
}

// One file failing leaves the other file's object and progress untouched.
{
  const fileA = {
    id: "a",
    acknowledgedBytes: 900,
    inFlightBytes: 40,
    status: "uploading" as const,
    errorMessage: null,
    serverComplete: false,
  };
  const fileB = {
    id: "b",
    acknowledgedBytes: 400,
    inFlightBytes: 10,
    status: "uploading" as const,
    errorMessage: null,
    serverComplete: false,
  };
  const next = failUploadLane([fileA, fileB], "a", UPLOAD_CONNECTION_LOST);
  assert.equal(next[0].status, "failed");
  assert.equal(next[0].errorMessage, UPLOAD_CONNECTION_LOST);
  assert.equal(next[0].acknowledgedBytes, 900);
  assert.equal(next[0].inFlightBytes, 0);
  assert.equal(next[1], fileB);
  assert.equal(next[1].acknowledgedBytes, 400);
  assert.equal(next[1].status, "uploading");
  assert.equal(next[1].inFlightBytes, 10);
  assert.equal(fileA.acknowledgedBytes, 900);
}

console.log("upload-progress tests passed");
