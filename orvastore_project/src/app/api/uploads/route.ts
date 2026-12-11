import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { uploadProductImageBuffer } from "@/lib/catalog/server";
import { uploadMediaBuffer } from "@/lib/media/hostinger-media";
import { MAX_RECONCILIATION_FILE_BYTES } from "@/lib/reconciliation/excel-parser";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getMediaSettingsInternal, saveSettingsInternal } from "@/lib/settings/server";
import { clampMaxUploadSizeMb } from "@/lib/settings/settings-store";
import {
  acceptChunk,
  ChunkConflictError,
  deleteSession,
  markSessionComplete,
  readSession,
  readSessionBytes,
  sanitizeUploadFileName,
  type UploadSessionMeta,
  type UploadTarget,
} from "@/lib/uploads/chunk-store";
import { MAX_CHUNK_SIZE, parseContentRange } from "@/lib/uploads/upload-progress";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
}

function publicSession(meta: UploadSessionMeta) {
  return {
    success: true,
    uploadId: meta.uploadId,
    receivedBytes: meta.receivedBytes,
    totalBytes: meta.totalBytes,
    complete: meta.complete,
    url: meta.url,
    fileName: meta.fileName,
    target: meta.target,
    provider: meta.provider,
  };
}

function parseTarget(value: string | null): UploadTarget | null {
  if (value === "media" || value === "product" || value === "logo" || value === "blob") return value;
  return null;
}

async function maxBytesFor(target: UploadTarget): Promise<number> {
  if (target === "blob") return MAX_RECONCILIATION_FILE_BYTES;
  const settings = await getMediaSettingsInternal().catch(() => ({ maxUploadSizeMb: 10 }));
  return clampMaxUploadSizeMb(settings.maxUploadSizeMb) * 1024 * 1024;
}

async function finalizeSession(meta: UploadSessionMeta): Promise<UploadSessionMeta> {
  if (meta.complete) return meta;
  if (meta.receivedBytes !== meta.totalBytes) return meta;

  const stored = await readSessionBytes(meta.uploadId);
  if (!stored || stored.length !== meta.totalBytes) {
    throw new Error("Upload session is missing bytes.");
  }

  if (meta.target === "blob") {
    const done = await markSessionComplete(meta.uploadId, null, "staged");
    if (!done) throw new Error("Upload session disappeared before it could finish.");
    return done;
  }

  const bytes = stored;

  const folder = meta.target === "logo" || meta.folder === "branding" ? "branding" : "products";
  const uploaded =
    meta.target === "product"
      ? await uploadProductImageBuffer(bytes, meta.fileName, meta.mimeType)
      : await uploadMediaBuffer({
          bytes,
          name: meta.fileName,
          folder,
          claimedMime: meta.mimeType,
        });

  if (meta.target === "logo") {
    const saved = await saveSettingsInternal({ store: { logoUrl: uploaded.url } });
    if (!saved.success) throw new Error(saved.message || "تعذر حفظ الشعار.");
  }

  const done = await markSessionComplete(meta.uploadId, uploaded.url, uploaded.provider);
  if (!done) throw new Error("Upload session disappeared before it could finish.");
  return done;
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) return unauthorized();
  const id = request.nextUrl.searchParams.get("id") || "";
  const meta = await readSession(id);
  if (!meta) return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
  return NextResponse.json(publicSession(meta));
}

export async function DELETE(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) return unauthorized();
  const id = request.nextUrl.searchParams.get("id") || "";
  await deleteSession(id);
  return NextResponse.json({ success: true });
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) return unauthorized();

  const uploadId = (request.headers.get("x-upload-id") || "").trim();
  const target = parseTarget(request.headers.get("x-upload-target"));
  if (!uploadId || !target) {
    return NextResponse.json({ success: false, error: "Upload id and target are required." }, { status: 400 });
  }

  try {
    if ((request.headers.get("x-upload-action") || "").toLowerCase() === "finalize") {
      const existing = await readSession(uploadId);
      if (!existing)
        return NextResponse.json({ success: false, error: "Not found", receivedBytes: 0 }, { status: 404 });
      if (existing.receivedBytes !== existing.totalBytes && !existing.complete) {
        return NextResponse.json(
          { success: false, error: "offset", receivedBytes: existing.receivedBytes, complete: false },
          { status: 409 },
        );
      }
      const done = await finalizeSession(existing);
      return NextResponse.json(publicSession(done));
    }

    const range = parseContentRange(request.headers.get("content-range"));
    if (!range) {
      return NextResponse.json({ success: false, error: "Content-Range is required." }, { status: 400 });
    }
    const declared = range.endInclusive - range.start + 1;
    if (declared > MAX_CHUNK_SIZE) {
      return NextResponse.json({ success: false, error: "Chunk is too large." }, { status: 413 });
    }

    const fileName = sanitizeUploadFileName(request.headers.get("x-file-name") || "file");
    const mimeType = (request.headers.get("x-file-type") || "application/octet-stream").slice(0, 120);
    const folder = request.headers.get("x-upload-folder") === "branding" ? "branding" : "products";
    const maxBytes = await maxBytesFor(target);
    const reader = request.body?.getReader();
    if (!reader) {
      return NextResponse.json({ success: false, error: "Upload body is required." }, { status: 400 });
    }

    let meta: UploadSessionMeta | null = null;
    let receivedThisRequest = 0;
    while (receivedThisRequest < declared) {
      const { done, value } = await reader.read();
      if (done || !value?.byteLength) break;
      let piece = Buffer.from(value);
      const room = declared - receivedThisRequest;
      if (piece.length > room) piece = piece.subarray(0, room);
      meta = await acceptChunk({
        uploadId,
        totalBytes: range.total,
        start: range.start + receivedThisRequest,
        bytes: piece,
        fileName,
        mimeType,
        target,
        folder,
        maxBytes,
      });
      receivedThisRequest += piece.length;
    }

    meta = meta ?? (await readSession(uploadId));
    if (!meta) {
      return NextResponse.json({ success: false, error: "Upload session was not stored." }, { status: 400 });
    }
    if (meta.receivedBytes >= meta.totalBytes) {
      meta = await finalizeSession(meta);
    }
    return NextResponse.json(publicSession(meta));
  } catch (err) {
    const saved = await readSession(uploadId).catch(() => null);
    if (err instanceof ChunkConflictError && (err.reason === "gap" || err.reason === "mismatch")) {
      return NextResponse.json(
        {
          success: false,
          error: "offset",
          receivedBytes: err.receivedBytes || saved?.receivedBytes || 0,
          complete: false,
        },
        { status: 409 },
      );
    }
    const status = err instanceof ChunkConflictError && (err.reason === "size" || err.reason === "type") ? 413 : 400;
    console.error("[API /api/uploads] error:", err instanceof Error ? err.name : "upload-error");
    return NextResponse.json(
      {
        success: false,
        error: safePublicErrorMessage(err, "Upload failed"),
        receivedBytes: saved?.receivedBytes ?? (err instanceof ChunkConflictError ? err.receivedBytes : 0),
        complete: false,
      },
      { status },
    );
  }
}
