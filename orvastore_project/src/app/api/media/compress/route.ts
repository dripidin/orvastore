import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import {
  assertSafeFilename,
  deleteMediaAsset,
  readMediaAssetBytes,
  sanitizeMediaFolder,
  writeCompressedMediaAsset,
} from "@/lib/media/hostinger-media";
import { inspectImageBuffer } from "@/lib/media/image-metadata";
import { compressMediaBuffer } from "@/lib/media/server-compress";
import { findMediaUsagesForUrl, rewriteMediaUrlReferences } from "@/lib/media/usage-scanner";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getMediaSettingsInternal } from "@/lib/settings/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return unauthorized();

  try {
    const body = (await request.json().catch(() => null)) as {
      folder?: string;
      filename?: string;
      quality?: number;
      maxDimension?: number | null;
    } | null;

    if (!body?.filename) {
      return NextResponse.json({ success: false, error: "اسم الملف مطلوب للضغط." }, { status: 400 });
    }

    const folder = sanitizeMediaFolder(body.folder, "products");
    const filename = assertSafeFilename(body.filename);
    const settings = await getMediaSettingsInternal().catch(() => ({ webpQuality: 0.8 }));
    const defaultQuality = Math.round((Number(settings.webpQuality) || 0.8) * 100);
    const requestedQuality = body.quality ?? defaultQuality;
    const requestedMaxDim = body.maxDimension === null ? null : (body.maxDimension ?? 1600);

    const { bytes, url: currentUrl } = await readMediaAssetBytes({ folder, filename });
    const inspected = inspectImageBuffer(bytes);
    const result = await compressMediaBuffer(bytes, {
      filename,
      mimeType: inspected.mimeType,
      quality: requestedQuality,
      maxDimension: requestedMaxDim,
    });

    if (!result.compressed) {
      const usages = await findMediaUsagesForUrl(currentUrl);
      return NextResponse.json({
        success: true,
        status: "skipped",
        reason: result.reason,
        oldUrl: currentUrl,
        newUrl: currentUrl,
        originalBytes: result.originalBytes,
        finalBytes: result.finalBytes,
        savedBytes: 0,
        savedPercent: 0,
        item: {
          folder,
          filename,
          url: currentUrl,
          sizeBytes: result.originalBytes,
          width: result.width,
          height: result.height,
          mimeType: inspected.mimeType,
          updatedAt: new Date().toISOString(),
          usages,
          usageCount: usages.length,
        },
      });
    }

    const saved = await writeCompressedMediaAsset({
      folder,
      oldFilename: filename,
      bytes: result.bytes,
      mimeType: result.mimeType,
    });

    let rewriteSummary = { updatedProducts: 0, updatedProductMedia: 0, updatedLogo: false };
    if (saved.oldUrl !== saved.newUrl) {
      rewriteSummary = await rewriteMediaUrlReferences(saved.oldUrl, saved.newUrl);
      // Delete the old file only after the new WebP exists and DB references are updated.
      await deleteMediaAsset({ folder, filename }).catch(() => undefined);
    }

    const usages = await findMediaUsagesForUrl(saved.newUrl);

    return NextResponse.json({
      success: true,
      status: "compressed",
      provider: saved.provider,
      oldUrl: saved.oldUrl,
      newUrl: saved.newUrl,
      convertedFrom: inspected.ext,
      isAnimated: result.isAnimated,
      pages: result.pages,
      originalBytes: result.originalBytes,
      finalBytes: result.finalBytes,
      savedBytes: result.savedBytes,
      savedPercent: result.savedPercent,
      rewriteSummary,
      item: {
        ...saved.item,
        usages,
        usageCount: usages.length,
      },
    });
  } catch (err) {
    console.error("[API /api/media/compress] POST error:", err);
    const rawMsg = err instanceof Error ? err.message : "";
    const status = rawMsg.includes("غير موجود") ? 404 : rawMsg.includes("غير متوفرة") ? 503 : 400;
    return NextResponse.json({ success: false, error: safePublicErrorMessage(err, "تعذر ضغط الملف.") }, { status });
  }
}
