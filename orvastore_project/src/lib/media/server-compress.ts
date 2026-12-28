/**
 * ORVA Store — Server-side Smart WebP Compression Engine
 *
 * Uses `sharp` (already bundled with Next.js) to compress static images
 * (JPG, PNG, WebP, AVIF) and animated GIF/WebP files into compact WebP
 * while preserving animation frames, delays, transparency, and EXIF rotation.
 */

const MIN_SAVINGS_RATIO = 0.02;

export interface CompressMediaOptions {
  filename: string;
  mimeType: string;
  quality?: number;
  /** Maximum width or height in pixels. Pass `null` to preserve 100% original dimensions. */
  maxDimension?: number | null;
}

export type CompressMediaResult =
  | {
      compressed: false;
      reason: "already_optimized";
      originalBytes: number;
      finalBytes: number;
      savedBytes: number;
      savedPercent: number;
      width: number | null;
      height: number | null;
      pages: number;
    }
  | {
      compressed: true;
      bytes: Buffer;
      ext: "webp";
      mimeType: "image/webp";
      originalBytes: number;
      finalBytes: number;
      savedBytes: number;
      savedPercent: number;
      width: number | null;
      height: number | null;
      pages: number;
      isAnimated: boolean;
    };

export function clampCompressionQuality(raw: unknown, fallback = 80): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(95, Math.max(50, num)));
}

export function clampMaxDimension(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === false || raw === 0) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(Math.min(4096, Math.max(320, num)));
}

async function loadSharp() {
  try {
    // biome-ignore lint/correctness/noUndeclaredDependencies: sharp is installed as an optional dependency of next and loaded dynamically
    const mod = await import("sharp");
    return mod.default;
  } catch {
    throw new Error("مكتبة ضغط الصور (sharp) غير متوفرة على الخادم حالياً.");
  }
}

export async function compressMediaBuffer(bytes: Buffer, options: CompressMediaOptions): Promise<CompressMediaResult> {
  if (!bytes || bytes.length === 0) {
    throw new Error("ملف الصورة فارغ.");
  }

  const sharp = await loadSharp();
  const originalBytes = bytes.length;
  const ext = options.filename.split(".").pop()?.toLowerCase() ?? "";
  const isGifOrWebp =
    ext === "gif" || ext === "webp" || options.mimeType === "image/gif" || options.mimeType === "image/webp";
  const quality = clampCompressionQuality(options.quality, 80);
  const maxDimension = clampMaxDimension(options.maxDimension);

  const meta = await sharp(bytes, { animated: isGifOrWebp, failOn: "none" }).metadata();
  const pages = meta.pages ?? 1;
  const isAnimated = pages > 1;

  let pipeline = sharp(bytes, { animated: isAnimated, failOn: "none" });
  if (!isAnimated) {
    pipeline = pipeline.rotate();
  }
  if (maxDimension !== null) {
    pipeline = pipeline.resize({
      width: maxDimension,
      height: maxDimension,
      fit: "inside",
      withoutEnlargement: true,
    });
  }

  const webpOutput = await pipeline
    .webp(isAnimated ? { quality: Math.min(82, quality), effort: 4, loop: meta.loop ?? 0 } : { quality, effort: 5 })
    .toBuffer({ resolveWithObject: true });

  const outBytes = webpOutput.data;
  const outWidth = webpOutput.info.width ?? meta.width ?? null;
  const outHeight = isAnimated
    ? webpOutput.info.height
      ? Math.round(webpOutput.info.height / pages)
      : (meta.pageHeight ?? null)
    : (webpOutput.info.height ?? null);

  if (!outBytes || outBytes.length === 0 || outBytes.length >= originalBytes * (1 - MIN_SAVINGS_RATIO)) {
    const srcHeight = isAnimated ? (meta.pageHeight ?? meta.height ?? null) : (meta.height ?? null);
    return {
      compressed: false,
      reason: "already_optimized",
      originalBytes,
      finalBytes: originalBytes,
      savedBytes: 0,
      savedPercent: 0,
      width: meta.width ?? null,
      height: srcHeight,
      pages,
    };
  }

  const savedBytes = originalBytes - outBytes.length;
  const savedPercent = Number(((savedBytes / originalBytes) * 100).toFixed(1));

  return {
    compressed: true,
    bytes: outBytes,
    ext: "webp",
    mimeType: "image/webp",
    originalBytes,
    finalBytes: outBytes.length,
    savedBytes,
    savedPercent,
    width: outWidth,
    height: outHeight,
    pages,
    isAnimated,
  };
}
