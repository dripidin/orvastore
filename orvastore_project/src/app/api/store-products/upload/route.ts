import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSessionOrLocalDevDemo } from "@/lib/auth/admin-auth";
import { uploadProductImage, uploadProductImageBuffer } from "@/lib/catalog/server";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { getMediaSettingsInternal } from "@/lib/settings/server";
import { clampMaxUploadSizeMb } from "@/lib/settings/settings-store";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_FILES = 20;

/** Admin: upload one product image (multipart binary or { dataUrl, name }) to Hostinger media storage. */
export async function POST(request: NextRequest) {
  if (!(await verifyAdminSessionOrLocalDevDemo(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      if (form.getAll("file").length + form.getAll("files").length > MAX_UPLOAD_FILES) {
        return NextResponse.json(
          { success: false, error: `الحد الأقصى لعدد الملفات المسموح به هو ${MAX_UPLOAD_FILES} ملفاً.` },
          { status: 400 },
        );
      }
      const file = form.get("file");
      if (!(file instanceof File) || file.size <= 0) {
        throw new Error("ملف الصورة مطلوب");
      }
      const mediaSettings = await getMediaSettingsInternal().catch(() => ({ maxUploadSizeMb: 10 }));
      const maxBytes = clampMaxUploadSizeMb(mediaSettings.maxUploadSizeMb) * 1024 * 1024;
      if (file.size > maxBytes) {
        return NextResponse.json(
          {
            success: false,
            error: `حجم الملف يتجاوز الحد الأقصى المسموح (${Math.round(maxBytes / (1024 * 1024))} MB).`,
          },
          { status: 413 },
        );
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      const res = await uploadProductImageBuffer(
        bytes,
        String(form.get("name") || file.name || "image"),
        file.type || null,
      );
      return NextResponse.json({ success: true, url: res.url, provider: res.provider });
    }

    const { dataUrl, name } = (await request.json()) as { dataUrl?: string; name?: string };
    if (!dataUrl) throw new Error("dataUrl مطلوب");
    const url = await uploadProductImage(dataUrl, name);
    return NextResponse.json({ success: true, url });
  } catch (err) {
    console.error("[API /api/store-products/upload] error:", err);
    return NextResponse.json({ success: false, error: safePublicErrorMessage(err, "Upload failed") }, { status: 400 });
  }
}
