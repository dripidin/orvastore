import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import {
  buildMediaPublicUrl,
  deleteMediaAsset,
  listMediaAssets,
  type MediaAssetItem,
  renameMediaAsset,
  resolveMediaBackend,
  sanitizeMediaFolder,
  uploadMediaBuffer,
  uploadMediaDataUrl,
} from "@/lib/media/hostinger-media";
import {
  findMediaUsagesForUrl,
  normalizeMediaCompareKey,
  rewriteMediaUrlReferences,
  scanAllMediaUsages,
  unlinkMediaUrlReferences,
} from "@/lib/media/usage-scanner";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getMediaSettingsInternal } from "@/lib/settings/server";
import { clampMaxUploadSizeMb } from "@/lib/settings/settings-store";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_FILES = 20;

function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return unauthorized();
  try {
    const [listing, settings, usageMap] = await Promise.all([
      listMediaAssets(),
      getMediaSettingsInternal(),
      scanAllMediaUsages(),
    ]);

    const items = listing.items.map((item) => {
      const usages = usageMap.get(normalizeMediaCompareKey(item.url)) ?? [];
      return {
        ...item,
        usages,
        usageCount: usages.length,
      };
    });

    return NextResponse.json({
      success: true,
      provider: listing.provider,
      publicBaseUrl: listing.publicBaseUrl,
      settings,
      items,
    });
  } catch (err) {
    console.error("[API /api/media] GET error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر جلب مكتبة الوسائط.") },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return unauthorized();
  try {
    const contentType = (request.headers.get("content-type") || "").toLowerCase();

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const folder = sanitizeMediaFolder(form.get("folder"), "products");
      const files = form.getAll("files");
      const singleFile = form.get("file");
      const rawEntries = [...files, ...(singleFile ? [singleFile] : [])].filter(
        (entry): entry is File => entry instanceof File,
      );

      if (rawEntries.length > MAX_UPLOAD_FILES) {
        return NextResponse.json(
          { success: false, error: `الحد الأقصى لعدد الملفات في الدفعة الواحدة هو ${MAX_UPLOAD_FILES} ملفاً.` },
          { status: 400 },
        );
      }

      const allEntries = rawEntries.filter((entry) => entry.size > 0);
      if (allEntries.length === 0) {
        return NextResponse.json({ success: false, error: "يرجى اختيار صورة واحدة على الأقل." }, { status: 400 });
      }

      const mediaSettings = await getMediaSettingsInternal().catch(() => ({ maxUploadSizeMb: 10 }));
      const maxBytes = clampMaxUploadSizeMb(mediaSettings.maxUploadSizeMb) * 1024 * 1024;
      for (const file of allEntries) {
        if (file.size > maxBytes) {
          return NextResponse.json(
            {
              success: false,
              error: `حجم الملف "${file.name}" يتجاوز الحد الأقصى المسموح (${Math.round(maxBytes / (1024 * 1024))} MB).`,
            },
            { status: 413 },
          );
        }
      }

      const uploaded: Array<MediaAssetItem & { usages: never[]; usageCount: number }> = [];
      let providerUsed = "hostinger-fs";
      for (const file of allEntries) {
        const bytes = Buffer.from(await file.arrayBuffer());
        const res = await uploadMediaBuffer({
          bytes,
          name: String(form.get("name") || file.name || "image"),
          folder,
          claimedMime: file.type || null,
        });
        providerUsed = res.provider;
        uploaded.push({ ...res.item, usages: [], usageCount: 0 });
      }

      return NextResponse.json({
        success: true,
        provider: providerUsed,
        item: uploaded[0],
        items: uploaded,
        url: uploaded[0].url,
      });
    }

    const body = (await request.json().catch(() => null)) as {
      dataUrl?: string;
      name?: string;
      folder?: string;
    } | null;
    if (!body?.dataUrl) {
      return NextResponse.json({ success: false, error: "dataUrl أو ملف صورة مطلوب." }, { status: 400 });
    }

    const res = await uploadMediaDataUrl({
      dataUrl: body.dataUrl,
      name: body.name ?? "image",
      folder: sanitizeMediaFolder(body.folder, "products"),
    });

    return NextResponse.json({
      success: true,
      provider: res.provider,
      item: { ...res.item, usages: [], usageCount: 0 },
      items: [{ ...res.item, usages: [], usageCount: 0 }],
      url: res.url,
    });
  } catch (err) {
    console.error("[API /api/media] POST error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "فشل رفع الصورة.") },
      { status: 400 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return unauthorized();
  try {
    const body = (await request.json().catch(() => null)) as {
      folder?: string;
      filename?: string;
      newName?: string;
      updateReferences?: boolean;
    } | null;

    if (!body?.filename || !body?.newName) {
      return NextResponse.json({ success: false, error: "اسم الملف الحالي والاسم الجديد مطلوبان." }, { status: 400 });
    }

    const folder = sanitizeMediaFolder(body.folder, "products");
    const renamed = await renameMediaAsset({
      folder,
      filename: body.filename,
      newName: body.newName,
    });

    let rewriteSummary = { updatedProducts: 0, updatedProductMedia: 0, updatedLogo: false };
    if (body.updateReferences !== false && renamed.oldUrl !== renamed.newUrl) {
      rewriteSummary = await rewriteMediaUrlReferences(renamed.oldUrl, renamed.newUrl);
    }

    const usages = await findMediaUsagesForUrl(renamed.newUrl);

    return NextResponse.json({
      success: true,
      provider: renamed.provider,
      oldUrl: renamed.oldUrl,
      newUrl: renamed.newUrl,
      rewriteSummary,
      item: {
        ...renamed.item,
        usages,
        usageCount: usages.length,
      },
    });
  } catch (err) {
    console.error("[API /api/media] PATCH error:", err);
    const rawMsg = err instanceof Error ? err.message : "";
    const status = rawMsg.includes("يوجد ملف آخر") ? 409 : rawMsg.includes("غير موجود") ? 404 : 400;
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "تعذر إعادة تسمية الملف.") },
      { status },
    );
  }
}

export async function DELETE(request: NextRequest) {
  if (!(await verifyAdminSession(request))) return unauthorized();
  try {
    const body = (await request.json().catch(() => null)) as {
      folder?: string;
      filename?: string;
      force?: boolean;
      unlinkReferences?: boolean;
    } | null;

    if (!body?.filename) {
      return NextResponse.json({ success: false, error: "اسم الملف مطلوب للحذف." }, { status: 400 });
    }

    const folder = sanitizeMediaFolder(body.folder, "products");
    const backend = await resolveMediaBackend();
    const targetUrl = buildMediaPublicUrl(backend.publicBaseUrl, folder, body.filename);
    const usages = await findMediaUsagesForUrl(targetUrl);

    if (usages.length > 0 && body.force !== true) {
      return NextResponse.json(
        {
          success: false,
          code: "MEDIA_IN_USE",
          error: `هذه الصورة مستخدمة حالياً في ${usages.length} موضع بالموقع. قم بفك ارتباطها أو أكّد الحذف الإجباري.`,
          usages,
        },
        { status: 409 },
      );
    }

    const deleted = await deleteMediaAsset({ folder, filename: body.filename });
    let unlinkSummary = { updatedProducts: 0, deletedProductMedia: 0, resetLogo: false };
    if (usages.length > 0 && body.unlinkReferences !== false) {
      unlinkSummary = await unlinkMediaUrlReferences(deleted.url);
    }

    return NextResponse.json({
      success: true,
      deleted: true,
      url: deleted.url,
      unlinkSummary,
    });
  } catch (err) {
    console.error("[API /api/media] DELETE error:", err);
    const rawMsg = err instanceof Error ? err.message : "";
    const status = rawMsg.includes("غير موجود") ? 404 : 400;
    return NextResponse.json({ success: false, error: safePublicErrorMessage(err, "تعذر حذف الصورة.") }, { status });
  }
}
