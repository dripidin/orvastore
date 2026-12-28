"use client";

import * as React from "react";

import Link from "next/link";

import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  FileImage,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Minimize2,
  Pencil,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { confirmAction } from "@/components/confirm-action-host";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { FileDropzone } from "@/components/uploads/file-dropzone";
import { prepareImageForUpload } from "@/lib/media/client-image-compress";
import { serializeUnsaved, unsavedAttr } from "@/lib/ui/unsaved";
import { UploadRejectedError } from "@/lib/uploads/upload-client";

interface MediaUsageLocation {
  kind: "product" | "product_media" | "store_logo";
  label: string;
  role: string;
  entityId?: string;
  slug?: string;
  href?: string;
}

interface MediaAssetRecord {
  folder: "products" | "branding";
  filename: string;
  url: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  mimeType: string;
  updatedAt: string;
  usages: MediaUsageLocation[];
  usageCount: number;
}

interface MediaSettingsState {
  maxUploadSizeMb: number;
  webpCompressionEnabled: boolean;
  webpQuality: number;
}

interface LegacyMigrationStatus {
  legacyUrlCount: number;
  legacyUrls: string[];
  affectedProducts: Array<{ id: string; name: string; slug: string }>;
  bucketObjectCount: number;
  canCleanupBucket: boolean;
}

const SIZE_PRESETS = [4, 10, 25, 50, 100] as const;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { ...extra };
}

function previewUrlWithVersion(url: string, updatedAt: string): string {
  if (!updatedAt) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${encodeURIComponent(updatedAt)}`;
}

interface CompressBatchSummary {
  total: number;
  compressed: number;
  skipped: number;
  failed: number;
  savedBytes: number;
  originalBytes: number;
}

export default function MediaLibraryPage() {
  const [items, setItems] = React.useState<MediaAssetRecord[]>([]);
  const [provider, setProvider] = React.useState<string>("hostinger-fs");
  const [publicBaseUrl, setPublicBaseUrl] = React.useState<string>("https://media.orva-store.com");
  const [loading, setLoading] = React.useState<boolean>(true);
  const [error, setError] = React.useState<string | null>(null);

  // Settings state (4MB – 100MB ladder + WebP toggle)
  const [maxUploadSizeMb, setMaxUploadSizeMb] = React.useState<number>(10);
  const [webpCompressionEnabled, setWebpCompressionEnabled] = React.useState<boolean>(true);
  const [webpQuality, setWebpQuality] = React.useState<number>(0.85);
  const [savedMediaSettingsSnapshot, setSavedMediaSettingsSnapshot] = React.useState<string>(() =>
    serializeUnsaved({ maxUploadSizeMb: 10, webpCompressionEnabled: true, webpQuality: 0.85 }),
  );
  const [savingSettings, setSavingSettings] = React.useState<boolean>(false);

  // Upload state
  const [uploadFolder, setUploadFolder] = React.useState<"products" | "branding">("products");
  const [uploadSummary, setUploadSummary] = React.useState<string | null>(null);

  // Filters
  const [search, setSearch] = React.useState<string>("");
  const [folderFilter, setFolderFilter] = React.useState<"all" | "products" | "branding">("all");
  const [usageFilter, setUsageFilter] = React.useState<"all" | "used" | "unused">("all");
  const [sortBy, setSortBy] = React.useState<"newest" | "largest" | "name">("newest");

  // Inspector Drawer state
  const [selected, setSelected] = React.useState<MediaAssetRecord | null>(null);
  const [renameStem, setRenameStem] = React.useState<string>("");
  const [updateReferencesOnRename, setUpdateReferencesOnRename] = React.useState<boolean>(true);
  const [renaming, setRenaming] = React.useState<boolean>(false);
  const [deleting, setDeleting] = React.useState<boolean>(false);
  const [deleteConflictUsages, setDeleteConflictUsages] = React.useState<MediaUsageLocation[] | null>(null);
  const [copiedUrl, setCopiedUrl] = React.useState<boolean>(false);
  const [legacyStatus, setLegacyStatus] = React.useState<LegacyMigrationStatus | null>(null);
  const [migratingLegacy, setMigratingLegacy] = React.useState<boolean>(false);
  const [cleaningLegacyBucket, setCleaningLegacyBucket] = React.useState<boolean>(false);

  // Compression state (single + Compress All)
  const [compressDialogOpen, setCompressDialogOpen] = React.useState<boolean>(false);
  const [compressMax1600, setCompressMax1600] = React.useState<boolean>(true);
  const [compressQuality, setCompressQuality] = React.useState<number>(80);
  const [compressingAll, setCompressingAll] = React.useState<boolean>(false);
  const [compressProgress, setCompressProgress] = React.useState<{
    done: number;
    total: number;
    currentName: string;
    savedBytes: number;
  } | null>(null);
  const [compressSummary, setCompressSummary] = React.useState<CompressBatchSummary | null>(null);
  const [compressingOne, setCompressingOne] = React.useState<boolean>(false);
  const [singleCompressNote, setSingleCompressNote] = React.useState<string | null>(null);
  const cancelCompressRef = React.useRef<boolean>(false);

  const loadMedia = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mediaResult, legacyResult] = await Promise.allSettled([
        fetch("/api/media", {
          method: "GET",
          headers: getAuthHeaders(),
          credentials: "same-origin",
          cache: "no-store",
        }),
        fetch("/api/media/migrate-legacy", {
          method: "GET",
          headers: getAuthHeaders(),
          credentials: "same-origin",
          cache: "no-store",
        }),
      ]);

      if (mediaResult.status !== "fulfilled") {
        throw mediaResult.reason;
      }
      const res = mediaResult.value;
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "تعذر تحميل مكتبة الوسائط.");
      }

      if (legacyResult.status === "fulfilled" && legacyResult.value.ok) {
        const legacyJson = await legacyResult.value.json().catch(() => null);
        if (legacyJson?.success) {
          setLegacyStatus({
            legacyUrlCount: Number(legacyJson.legacyUrlCount) || 0,
            legacyUrls: Array.isArray(legacyJson.legacyUrls) ? legacyJson.legacyUrls : [],
            affectedProducts: Array.isArray(legacyJson.affectedProducts) ? legacyJson.affectedProducts : [],
            bucketObjectCount: Number(legacyJson.bucketObjectCount) || 0,
            canCleanupBucket: Boolean(legacyJson.canCleanupBucket),
          });
        }
      }

      const nextItems: MediaAssetRecord[] = Array.isArray(json.items) ? json.items : [];
      setItems(nextItems);
      setProvider(json.provider || "hostinger-fs");
      setPublicBaseUrl(json.publicBaseUrl || "https://media.orva-store.com");
      if (json.settings) {
        const s = json.settings as MediaSettingsState;
        const nextMax = Number(s.maxUploadSizeMb) || 10;
        const nextWebp = s.webpCompressionEnabled !== false;
        const nextQuality = Number(s.webpQuality) || 0.85;
        setMaxUploadSizeMb(nextMax);
        setWebpCompressionEnabled(nextWebp);
        setWebpQuality(nextQuality);
        setSavedMediaSettingsSnapshot(
          serializeUnsaved({
            maxUploadSizeMb: nextMax,
            webpCompressionEnabled: nextWebp,
            webpQuality: nextQuality,
          }),
        );
      }
      setSelected((prev) =>
        prev ? (nextItems.find((x) => x.folder === prev.folder && x.filename === prev.filename) ?? null) : null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الاتصال بخادم الوسائط.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadMedia();
  }, [loadMedia]);

  const handleMigrateLegacy = async () => {
    setMigratingLegacy(true);
    try {
      const res = await fetch("/api/media/migrate-legacy", {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "same-origin",
        body: JSON.stringify({ action: "migrate" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "تعذر ترحيل الصور القديمة.");
      }
      const migratedCount = Array.isArray(json.migrated) ? json.migrated.length : 0;
      toast.add({
        title: "تم ترحيل الصور القديمة بنجاح",
        description:
          migratedCount > 0
            ? `تم نقل وربط ${migratedCount} صورة على سيرفر Hostinger (${publicBaseUrl}). الروابط المتبقية في Supabase: ${json.legacyUrlCount ?? 0}.`
            : "لا توجد روابط قديمة متبقية في قاعدة البيانات.",
        type: "success",
      });
      await loadMedia();
    } catch (err) {
      toast.add({
        title: "فشل ترحيل الصور القديمة",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setMigratingLegacy(false);
    }
  };

  const handleCleanupLegacyBucket = async () => {
    const confirmed = await confirmAction({
      title: "حذف أرشيف Supabase Storage؟",
      description:
        "سيتم حذف الملفات المؤرشفة من سلة product-images. تأكد أولاً أن جميع الصور تعمل من استضافة Hostinger.",
      confirmLabel: "حذف الأرشيف",
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    setCleaningLegacyBucket(true);
    try {
      const res = await fetch("/api/media/migrate-legacy", {
        method: "POST",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "same-origin",
        body: JSON.stringify({ action: "cleanup_bucket" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "تعذر تنظيف سلة Supabase.");
      }
      toast.add({
        title: "تم تنظيف أرشيف Supabase Storage",
        description: `تمت إزالة ${json.deletedCount ?? 0} ملف قديم من سلة product-images بأمان.`,
        type: "success",
      });
      await loadMedia();
    } catch (err) {
      toast.add({
        title: "تعذر التنظيف",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setCleaningLegacyBucket(false);
    }
  };

  const openInspector = (item: MediaAssetRecord) => {
    setSelected(item);
    setRenameStem(item.filename.replace(/\.[a-z0-9]+$/i, ""));
    setDeleteConflictUsages(null);
    setCopiedUrl(false);
    setSingleCompressNote(null);
  };

  const requestCompressAsset = async (item: MediaAssetRecord, quality: number, maxDimension: number | null) => {
    const res = await fetch("/api/media/compress", {
      method: "POST",
      headers: getAuthHeaders({ "Content-Type": "application/json" }),
      credentials: "same-origin",
      body: JSON.stringify({
        folder: item.folder,
        filename: item.filename,
        quality,
        maxDimension,
      }),
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      error?: string;
      status?: "compressed" | "skipped";
      originalBytes?: number;
      finalBytes?: number;
      savedBytes?: number;
      savedPercent?: number;
      isAnimated?: boolean;
      item?: MediaAssetRecord;
    } | null;
    if (!res.ok || !json?.success) {
      throw new Error(json?.error ?? `تعذر ضغط ${item.filename}`);
    }
    return json;
  };

  const handleCompressAll = async () => {
    if (items.length === 0 || compressingAll) return;
    setCompressDialogOpen(false);
    setCompressingAll(true);
    setCompressSummary(null);
    cancelCompressRef.current = false;

    const queue = [...items];
    const maxDimension = compressMax1600 ? 1600 : null;
    let compressed = 0;
    let skipped = 0;
    let failed = 0;
    let savedBytes = 0;
    let originalBytes = 0;

    try {
      for (let i = 0; i < queue.length; i += 1) {
        if (cancelCompressRef.current) break;
        const target = queue[i];
        setCompressProgress({
          done: i,
          total: queue.length,
          currentName: target.filename,
          savedBytes,
        });
        try {
          const result = await requestCompressAsset(target, compressQuality, maxDimension);
          originalBytes += Number(result.originalBytes) || 0;
          if (result.status === "compressed") {
            compressed += 1;
            savedBytes += Number(result.savedBytes) || 0;
          } else {
            skipped += 1;
          }
        } catch {
          failed += 1;
        }
      }

      const summary: CompressBatchSummary = {
        total: queue.length,
        compressed,
        skipped,
        failed,
        savedBytes,
        originalBytes,
      };
      setCompressSummary(summary);
      toast.add({
        title: cancelCompressRef.current ? "تم إيقاف الضغط" : "اكتمل ضغط الوسائط",
        description: `تم ضغط ${compressed} ملف، وتخطي ${skipped}${failed > 0 ? `، وفشل ${failed}` : ""} — التوفير: ${formatBytes(savedBytes)}.`,
        type: failed > 0 && compressed === 0 ? "error" : "success",
      });
      await loadMedia();
    } finally {
      setCompressingAll(false);
      setCompressProgress(null);
      cancelCompressRef.current = false;
    }
  };

  const handleCompressSingle = async () => {
    if (!selected || compressingOne || compressingAll) return;
    setCompressingOne(true);
    setSingleCompressNote(null);
    try {
      const maxDimension = compressMax1600 ? 1600 : null;
      const result = await requestCompressAsset(selected, compressQuality, maxDimension);
      if (result.status === "compressed") {
        const msg = `${formatBytes(result.originalBytes ?? 0)} ← ${formatBytes(result.finalBytes ?? 0)} (-${result.savedPercent ?? 0}%)${result.isAnimated ? " · WebP متحركة" : ""}`;
        setSingleCompressNote(msg);
        toast.add({ title: "تم ضغط الملف بنجاح", description: msg, type: "success" });
        await loadMedia();
        if (result.item) {
          setSelected(result.item);
          setRenameStem(result.item.filename.replace(/\.[a-z0-9]+$/i, ""));
        }
      } else {
        setSingleCompressNote("الملف محسّن بالفعل ولا يحتاج لضغط إضافي.");
        toast.add({ title: "محسّن بالفعل", description: `${selected.filename} بأصغر حجم مناسب.`, type: "info" });
      }
    } catch (err) {
      toast.add({
        title: "فشل ضغط الملف",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setCompressingOne(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/media/settings", {
        method: "PATCH",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "same-origin",
        body: JSON.stringify({
          maxUploadSizeMb,
          webpCompressionEnabled,
          webpQuality,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "فشل حفظ الإعدادات.");
      }
      setMaxUploadSizeMb(json.settings.maxUploadSizeMb);
      setWebpCompressionEnabled(json.settings.webpCompressionEnabled);
      setWebpQuality(json.settings.webpQuality);
      setSavedMediaSettingsSnapshot(
        serializeUnsaved({
          maxUploadSizeMb: json.settings.maxUploadSizeMb,
          webpCompressionEnabled: json.settings.webpCompressionEnabled,
          webpQuality: json.settings.webpQuality,
        }),
      );
      toast.add({
        title: "تم حفظ إعدادات الوسائط",
        description: `الحد الأقصى للرفع الآن ${json.settings.maxUploadSizeMb} MB (بدون تقييد للمقاسات).`,
        type: "success",
      });
    } catch (err) {
      toast.add({
        title: "تعذر حفظ الإعدادات",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const prepareMediaFile = async (file: File) => {
    const prepared = await prepareImageForUpload(file, {
      webpEnabled: webpCompressionEnabled,
      quality: webpQuality,
    });
    const maxBytes = maxUploadSizeMb * 1024 * 1024;
    if (prepared.file.size > maxBytes) {
      throw new UploadRejectedError(
        `حجم الملف «${prepared.file.name}» (${formatBytes(prepared.file.size)}) يتجاوز الحد الأقصى المضبوط (${maxUploadSizeMb} MB).`,
      );
    }
    return prepared.file;
  };

  const handleRename = async () => {
    if (!selected || !renameStem.trim()) return;
    setRenaming(true);
    try {
      const res = await fetch("/api/media", {
        method: "PATCH",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "same-origin",
        body: JSON.stringify({
          folder: selected.folder,
          filename: selected.filename,
          newName: renameStem.trim(),
          updateReferences: updateReferencesOnRename,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "تعذر تغيير اسم الملف.");
      }
      const rw = json.rewriteSummary;
      const rwParts: string[] = [];
      if (rw?.updatedProducts) rwParts.push(`${rw.updatedProducts} منتج`);
      if (rw?.updatedProductMedia) rwParts.push(`${rw.updatedProductMedia} سجل وسائط`);
      if (rw?.updatedLogo) rwParts.push("شعار المتجر");

      toast.add({
        title: "تم تغيير الاسم بنجاح",
        description:
          rwParts.length > 0
            ? `الاسم الجديد: ${json.item.filename} — وتم تحديث الروابط تلقائياً في: ${rwParts.join("، ")}.`
            : `الاسم الجديد: ${json.item.filename}`,
        type: "success",
      });

      await loadMedia();
      if (json.item) {
        setSelected(json.item);
        setRenameStem(json.item.filename.replace(/\.[a-z0-9]+$/i, ""));
      }
    } catch (err) {
      toast.add({
        title: "فشل تغيير الاسم",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setRenaming(false);
    }
  };

  const handleDelete = async (force = false) => {
    if (!selected) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/media", {
        method: "DELETE",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        credentials: "same-origin",
        body: JSON.stringify({
          folder: selected.folder,
          filename: selected.filename,
          force,
          unlinkReferences: force,
        }),
      });
      const json = await res.json().catch(() => null);

      if (res.status === 409 && json?.code === "MEDIA_IN_USE") {
        setDeleteConflictUsages(json.usages || selected.usages);
        return;
      }

      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "فشل حذف الملف.");
      }

      toast.add({
        title: "تم حذف الصورة",
        description: force
          ? `حُذفت الصورة ${selected.filename} وتم فك ارتباطها بأمان من المنتجات.`
          : `حُذفت الصورة ${selected.filename} من سيرفر الوسائط.`,
        type: "success",
      });
      setSelected(null);
      setDeleteConflictUsages(null);
      await loadMedia();
    } catch (err) {
      toast.add({
        title: "تعذر الحذف",
        description: err instanceof Error ? err.message : "حاول مجدداً.",
        type: "error",
      });
    } finally {
      setDeleting(false);
    }
  };

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      toast.add({ title: "تم نسخ الرابط", description: url, type: "success" });
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      toast.add({ title: "تعذر النسخ", type: "error" });
    }
  };

  const stats = React.useMemo(() => {
    const totalBytes = items.reduce((acc, i) => acc + (i.sizeBytes || 0), 0);
    const usedCount = items.filter((i) => i.usageCount > 0).length;
    const gifCount = items.filter((i) => i.mimeType === "image/gif" || /\.gif$/i.test(i.filename)).length;
    return {
      totalCount: items.length,
      totalBytes,
      usedCount,
      unusedCount: items.length - usedCount,
      gifCount,
    };
  }, [items]);

  const filteredItems = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (folderFilter !== "all" && item.folder !== folderFilter) return false;
      if (usageFilter === "used" && item.usageCount === 0) return false;
      if (usageFilter === "unused" && item.usageCount > 0) return false;
      if (!q) return true;
      return (
        item.filename.toLowerCase().includes(q) ||
        item.usages.some((u) => u.label.toLowerCase().includes(q) || u.role.toLowerCase().includes(q))
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === "largest") return b.sizeBytes - a.sizeBytes;
      if (sortBy === "name") return a.filename.localeCompare(b.filename);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [items, folderFilter, usageFilter, search, sortBy]);

  const selectedExt = selected?.filename.match(/(\.[a-z0-9]+)$/i)?.[1] ?? "";

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
            <FolderOpen className="size-7 text-primary" />
            مكتبة وسائط ORVA Store
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            إدارة مركزية للصور على Hostinger ({publicBaseUrl}) — مقاسات بكسل غير مقيدة، تحكم بالاسم، كشف أماكن
            الاستخدام، وحماية من استهلاك Supabase Egress.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="gap-1.5 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          >
            <Server className="size-3.5" />
            {provider === "hostinger-fs"
              ? "متصل بقرص Hostinger مباشرة"
              : provider === "hostinger-bridge"
                ? "متصل بجسر Hostinger HTTPS"
                : "وضع التطوير المحلي"}
          </Badge>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setCompressQuality(Math.min(92, Math.max(60, Math.round(webpQuality * 100) || 80)));
              setCompressDialogOpen(true);
            }}
            disabled={loading || compressingAll || items.length === 0}
            className="gap-1.5"
          >
            {compressingAll ? <Loader2 className="size-3.5 animate-spin" /> : <Minimize2 className="size-3.5" />}
            {compressingAll && compressProgress
              ? `ضغط ${compressProgress.done + 1}/${compressProgress.total}`
              : "ضغط الكل"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadMedia()}
            disabled={loading || compressingAll}
            className="gap-1.5"
          >
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
            تحديث
          </Button>
        </div>
      </header>

      {/* Live Batch Compression Progress / Summary */}
      {compressingAll && compressProgress && (
        <Alert className="border-primary/40 bg-primary/5">
          <Loader2 className="size-4 animate-spin text-primary" />
          <AlertTitle className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
            <span>
              جارٍ ضغط الوسائط ({compressProgress.done + 1} / {compressProgress.total}) — وفّرت{" "}
              {formatBytes(compressProgress.savedBytes)}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                cancelCompressRef.current = true;
              }}
              className="gap-1"
            >
              <X className="size-3" />
              إيقاف
            </Button>
          </AlertTitle>
          <AlertDescription className="mt-2 space-y-2 text-xs">
            <div className="truncate font-mono text-muted-foreground" dir="ltr">
              {compressProgress.currentName}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-[width] duration-300"
                style={{ width: `${Math.round(((compressProgress.done + 1) / compressProgress.total) * 100)}%` }}
              />
            </div>
          </AlertDescription>
        </Alert>
      )}
      {!compressingAll && compressSummary && (
        <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100">
          <Check className="size-4 text-emerald-600" />
          <AlertTitle className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
            <span>
              اكتمل الضغط: تم ضغط {compressSummary.compressed} ملف · تخطي {compressSummary.skipped}
              {compressSummary.failed > 0 ? ` · فشل ${compressSummary.failed}` : ""} — التوفير الإجمالي:{" "}
              {formatBytes(compressSummary.savedBytes)}
              {compressSummary.originalBytes > 0 && compressSummary.savedBytes > 0
                ? ` (-${((compressSummary.savedBytes / compressSummary.originalBytes) * 100).toFixed(1)}%)`
                : ""}
            </span>
            <Button type="button" size="xs" variant="ghost" onClick={() => setCompressSummary(null)}>
              إخفاء
            </Button>
          </AlertTitle>
        </Alert>
      )}

      {/* Legacy Supabase Storage Migration Warning / Status Banner */}
      {legacyStatus && legacyStatus.legacyUrlCount > 0 ? (
        <Alert className="border-amber-500/50 bg-amber-500/10 text-amber-950 dark:text-amber-100">
          <AlertTriangle className="size-4 text-amber-600" />
          <AlertTitle className="flex flex-wrap items-center justify-between gap-2 font-bold">
            <span>
              تنبيه: تم رصد {legacyStatus.legacyUrlCount} رابط صور قديم في قاعدة البيانات ما زال يستهلك Supabase Cached
              Egress
            </span>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleMigrateLegacy()}
              disabled={migratingLegacy}
              className="gap-1.5 bg-amber-600 text-white hover:bg-amber-700"
            >
              {migratingLegacy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
              {migratingLegacy ? "جاري الترحيل..." : "ترحيل الصور القديمة إلى Hostinger الآن"}
            </Button>
          </AlertTitle>
          <AlertDescription className="mt-1 text-xs leading-relaxed">
            سيتم نسخ الصور إلى {publicBaseUrl}/products/ وتحديث روابط المنتجات تلقائياً بنقرة واحدة بدون حذف الملفات من
            Supabase حتى تتأكد بنفسك.
            {legacyStatus.affectedProducts.length > 0 && (
              <span className="mt-1 block font-medium">
                المنتجات المتأثرة: {legacyStatus.affectedProducts.map((p) => p.name).join("، ")}
              </span>
            )}
          </AlertDescription>
        </Alert>
      ) : legacyStatus && legacyStatus.bucketObjectCount > 0 ? (
        <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100">
          <Check className="size-4 text-emerald-600" />
          <AlertTitle className="flex flex-wrap items-center justify-between gap-2 font-bold">
            <span>جميع روابط المتجر تشتغل الآن من Hostinger (0 روابط Supabase في قاعدة البيانات)</span>
            {legacyStatus.canCleanupBucket && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCleanupLegacyBucket()}
                disabled={cleaningLegacyBucket}
                className="gap-1.5 border-emerald-600/40 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-200"
              >
                {cleaningLegacyBucket ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                {cleaningLegacyBucket
                  ? "جاري تنظيف السلة..."
                  : `تنظيف أرشيف Supabase القديم (${legacyStatus.bucketObjectCount} ملفات)`}
              </Button>
            )}
          </AlertTitle>
          <AlertDescription className="mt-1 text-xs">
            توجد {legacyStatus.bucketObjectCount} ملفات مؤرشفة في سلة product-images القديمة كنسخة أمان؛ لا تستهلك أي
            Egress طالما لم تعد مستخدمة ويمكنك تنظيفها متى أردت.
          </AlertDescription>
        </Alert>
      ) : null}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>إجمالي الملفات</span>
            <FileImage className="size-4 text-primary" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums">{stats.totalCount}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>المساحة المستخدمة على Hostinger</span>
            <HardDrive className="size-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold tabular-nums">{formatBytes(stats.totalBytes)}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>صور نشطة في المتجر</span>
            <Check className="size-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-emerald-600 tabular-nums">{stats.usedCount}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>صور غير مستخدمة</span>
            <Sparkles className="size-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-amber-600 tabular-nums">{stats.unusedCount}</div>
        </Card>
      </section>

      {/* Settings Ladder (4MB – 100MB) + Upload Box */}
      <section className="grid gap-6 lg:grid-cols-12">
        {/* Settings Card */}
        <Card
          className="min-w-0 lg:col-span-5"
          unsaved={
            serializeUnsaved({ maxUploadSizeMb, webpCompressionEnabled, webpQuality }) !== savedMediaSettingsSnapshot
          }
        >
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-bold">تخصيص حجم الرفع والضغط (Admin Media Rules)</CardTitle>
            <CardDescription className="text-xs">
              المقاسات (العرض × الارتفاع) غير مقيدة تماماً. تحكّم فقط بالحد الأقصى لحجم الملف من 4 إلى 100 ميغابايت واحفظ
              التغيير.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold">سلم الحد الأقصى لحجم الملف</Label>
                <Badge className="font-mono text-xs">{maxUploadSizeMb} MB</Badge>
              </div>
              <div dir="ltr" className="py-1">
                <Slider
                  min={4}
                  max={100}
                  step={1}
                  value={[maxUploadSizeMb]}
                  onValueChange={(vals) => {
                    const next = Array.isArray(vals) ? Number(vals[0]) : Number(vals);
                    if (Number.isFinite(next)) setMaxUploadSizeMb(Math.min(100, Math.max(4, Math.round(next))));
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                {SIZE_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="xs"
                    variant={maxUploadSizeMb === preset ? "default" : "outline"}
                    onClick={() => setMaxUploadSizeMb(preset)}
                    className="font-mono"
                  >
                    {preset} MB
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border p-3.5">
              <div className="space-y-0.5">
                <Label htmlFor="media-webp-toggle" className="cursor-pointer text-xs font-bold">
                  ضغط تلقائي بصيغة WebP قبل الرفع
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  يقلّص حجم الملف مع الحفاظ 100% على أبعاد الصورة الأصلية دون أي تصغير أو قص.
                </p>
              </div>
              <Switch
                id="media-webp-toggle"
                checked={webpCompressionEnabled}
                onCheckedChange={(checked) => setWebpCompressionEnabled(Boolean(checked))}
              />
            </div>

            {webpCompressionEnabled && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs">
                <span className="text-muted-foreground">جودة ضغط WebP:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: "اقتصادي (75%)", val: 0.75 },
                    { label: "متوازن (85%)", val: 0.85 },
                    { label: "فائق (92%)", val: 0.92 },
                  ].map((q) => (
                    <Button
                      key={q.val}
                      type="button"
                      size="xs"
                      variant={Math.abs(webpQuality - q.val) < 0.02 ? "default" : "outline"}
                      onClick={() => setWebpQuality(q.val)}
                    >
                      {q.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <Button
              type="button"
              onClick={() => void handleSaveSettings()}
              disabled={savingSettings}
              className="w-full gap-1.5"
            >
              {savingSettings ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {savingSettings ? "جارٍ الحفظ في قاعدة البيانات..." : "حفظ إعدادات الحجم والضغط"}
            </Button>
          </CardContent>
        </Card>

        {/* Upload Zone Card */}
        <Card className="min-w-0 lg:col-span-7">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold">رفع صور جديدة إلى مكتبة Hostinger</CardTitle>
                <CardDescription className="text-xs">
                  صيغ مدعومة: JPG, PNG, WebP, GIF, AVIF · مقاسات حرة · حتى {maxUploadSizeMb} MB للملف.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant={uploadFolder === "products" ? "default" : "outline"}
                  onClick={() => setUploadFolder("products")}
                >
                  مجلد المنتجات (products)
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={uploadFolder === "branding" ? "default" : "outline"}
                  onClick={() => setUploadFolder("branding")}
                >
                  الشعارات (branding)
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <FileDropzone
              target="media"
              folder={uploadFolder}
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
              maxBytes={maxUploadSizeMb * 1024 * 1024}
              idleTitle="اسحب الصور وأفلتها هنا، أو اضغط للاختيار"
              idleHint={
                webpCompressionEnabled
                  ? `ضغط WebP التلقائي مفعّل (${Math.round(webpQuality * 100)}%) بدون تقييد للأبعاد`
                  : "الرفع بالصيغة والأبعاد الأصلية بدون ضغط"
              }
              prepareFile={prepareMediaFile}
              onUploaded={(result) => {
                const msg = `تم رفع ${result.fileName} إلى ${uploadFolder}/.`;
                setUploadSummary(msg);
                setError(null);
                toast.add({ title: "تم رفع الوسائط", description: msg, type: "success" });
                void loadMedia();
              }}
            />

            {uploadSummary && (
              <Alert className="border-emerald-500/40 bg-emerald-500/10 py-2.5 text-xs">
                <Check className="size-4 text-emerald-600" />
                <AlertDescription className="text-emerald-800 dark:text-emerald-200">{uploadSummary}</AlertDescription>
              </Alert>
            )}
            {error && (
              <Alert variant="destructive" className="py-2.5 text-xs">
                <AlertTriangle className="size-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Library Grid */}
      <Card>
        <CardHeader className="border-b pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث باسم الصورة أو اسم المنتج المستخدمة فيه..."
                className="ps-9 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "الكل" },
                  { id: "products", label: "المنتجات" },
                  { id: "branding", label: "الشعارات" },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  size="xs"
                  variant={folderFilter === tab.id ? "default" : "outline"}
                  onClick={() => setFolderFilter(tab.id)}
                >
                  {tab.label}
                </Button>
              ))}

              <span className="mx-1 text-muted-foreground">|</span>

              {(
                [
                  { id: "all", label: "كل الحالات" },
                  { id: "used", label: "مستخدمة" },
                  { id: "unused", label: "غير مستخدمة" },
                ] as const
              ).map((u) => (
                <Button
                  key={u.id}
                  type="button"
                  size="xs"
                  variant={usageFilter === u.id ? "secondary" : "ghost"}
                  onClick={() => setUsageFilter(u.id)}
                >
                  {u.label}
                </Button>
              ))}

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "newest" | "largest" | "name")}
                className="h-7 rounded-md border bg-background px-2 text-xs"
              >
                <option value="newest">الأحدث</option>
                <option value="largest">الأكبر حجماً</option>
                <option value="name">الاسم (A-Z)</option>
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
              جارٍ فحص مكتبة الوسائط وأماكن الاستخدام...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              <ImageIcon className="mx-auto mb-2 size-10 opacity-35" />
              لا توجد وسائط مطابقة للفلتر الحالي.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {filteredItems.map((item) => (
                <article
                  key={`${item.folder}/${item.filename}`}
                  className="group overflow-hidden rounded-xl border bg-card transition hover:border-primary/50 hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => openInspector(item)}
                    className="block w-full cursor-pointer text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <div className="relative aspect-square w-full overflow-hidden bg-muted/40">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={previewUrlWithVersion(item.url, item.updatedAt)}
                        alt={item.filename}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                      <Badge className="absolute top-2 right-2 bg-background/90 text-[10px] text-foreground backdrop-blur">
                        {item.folder}
                      </Badge>
                      <Badge
                        variant={item.usageCount > 0 ? "default" : "secondary"}
                        className={`absolute bottom-2 left-2 text-[10px] ${
                          item.usageCount > 0 ? "bg-emerald-600 text-white" : "bg-background/90 text-muted-foreground"
                        }`}
                      >
                        {item.usageCount > 0 ? `مستخدم (${item.usageCount})` : "غير مستخدم"}
                      </Badge>
                    </div>

                    <div className="space-y-1.5 p-3">
                      <div
                        className="truncate font-mono text-xs font-bold text-foreground"
                        dir="ltr"
                        title={item.filename}
                      >
                        {item.filename}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{formatBytes(item.sizeBytes)}</span>
                        <span dir="ltr">
                          {item.width && item.height
                            ? `${item.width} × ${item.height} px`
                            : item.mimeType.replace("image/", "").toUpperCase()}
                        </span>
                      </div>
                    </div>
                  </button>
                </article>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* File Inspector & Management Drawer */}
      <Sheet open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent
          side="left"
          data-unsaved={unsavedAttr(
            Boolean(selected && renameStem.trim() !== selected.filename.replace(/\.[a-z0-9]+$/i, "")),
          )}
          className="flex w-[95vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
          dir="rtl"
        >
          {selected && (
            <>
              <SheetHeader className="border-b bg-muted/30 px-5 py-4 text-start">
                <SheetTitle className="truncate pe-8 font-mono text-sm font-bold" dir="ltr">
                  {selected.filename}
                </SheetTitle>
                <SheetDescription className="text-xs">
                  تفاصيل الملف، تغيير الاسم وتحديث الروابط، وأين تُستخدم الصورة في المتجر.
                </SheetDescription>
              </SheetHeader>

              <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
                {/* Preview */}
                <div className="overflow-hidden rounded-xl border bg-muted/30">
                  <div className="relative flex max-h-64 items-center justify-center p-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewUrlWithVersion(selected.url, selected.updatedAt)}
                      alt={selected.filename}
                      className="max-h-60 w-auto rounded object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t bg-background px-3 py-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground" dir="ltr">
                      {selected.url}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void copyUrl(selected.url)}
                        className="gap-1"
                      >
                        {copiedUrl ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                        نسخ
                      </Button>
                      <a
                        href={selected.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] hover:bg-muted"
                      >
                        <ExternalLink className="size-3" />
                        فتح
                      </a>
                    </div>
                  </div>
                </div>

                {/* General Info */}
                <section className="space-y-2 rounded-xl border p-3.5">
                  <h3 className="font-bold text-foreground">معلومات الملف</h3>
                  <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                    <div className="rounded-lg bg-muted/40 p-2">
                      <span className="block text-muted-foreground">الحجم الفعلي</span>
                      <strong className="font-mono text-foreground">{formatBytes(selected.sizeBytes)}</strong>
                    </div>
                    <div className="rounded-lg bg-muted/40 p-2">
                      <span className="block text-muted-foreground">المقاسات (غير مقيدة)</span>
                      <strong className="font-mono text-foreground" dir="ltr">
                        {selected.width && selected.height ? `${selected.width} × ${selected.height} px` : "—"}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-muted/40 p-2">
                      <span className="block text-muted-foreground">الصيغة والمجلد</span>
                      <strong className="font-mono text-foreground" dir="ltr">
                        {selected.mimeType} · /{selected.folder}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-muted/40 p-2">
                      <span className="block text-muted-foreground">آخر تعديل</span>
                      <strong className="text-foreground">
                        {new Date(selected.updatedAt).toLocaleString("ar-DZ")}
                      </strong>
                    </div>
                  </div>
                </section>

                {/* Compress Single File */}
                <section className="space-y-2.5 rounded-xl border p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-foreground">
                      <Minimize2 className="size-3.5 text-primary" />
                      <span>ضغط وتحسين الملف</span>
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      WebP
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <Label htmlFor="compress-single-max-dim" className="cursor-pointer text-[11px] font-normal text-muted-foreground">
                      تحديد الحد الأقصى للأبعاد (1600px)
                    </Label>
                    <Switch
                      id="compress-single-max-dim"
                      checked={compressMax1600}
                      onCheckedChange={(v) => setCompressMax1600(Boolean(v))}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleCompressSingle()}
                    disabled={compressingOne || compressingAll}
                    className="w-full gap-1.5"
                  >
                    {compressingOne ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Minimize2 className="size-3.5" />
                    )}
                    {compressingOne ? "جارٍ الضغط..." : "ضغط هذا الملف الآن"}
                  </Button>
                  {singleCompressNote && (
                    <p className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-[11px] font-medium text-foreground">
                      {singleCompressNote}
                    </p>
                  )}
                </section>

                {/* Rename Section */}
                <section className="space-y-3 rounded-xl border p-3.5">
                  <div className="flex items-center gap-1.5 font-bold text-foreground">
                    <Pencil className="size-3.5 text-primary" />
                    <span>تغيير اسم الملف</span>
                  </div>
                  <div className="flex items-center gap-2" dir="ltr">
                    <Input
                      value={renameStem}
                      onChange={(e) => setRenameStem(e.target.value)}
                      placeholder="new-image-name"
                      className="h-8 flex-1 font-mono text-xs"
                    />
                    <Badge variant="outline" className="h-8 shrink-0 font-mono">
                      {selectedExt}
                    </Badge>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={updateReferencesOnRename}
                      onChange={(e) => setUpdateReferencesOnRename(e.target.checked)}
                      className="rounded border-input"
                    />
                    <span>تحديث الرابط الجديد تلقائياً في كل المنتجات وإعدادات الشعار (يمنع كسر الصور)</span>
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleRename()}
                    disabled={
                      renaming || !renameStem.trim() || `${renameStem.trim()}${selectedExt}` === selected.filename
                    }
                    className="w-full gap-1.5"
                  >
                    {renaming ? <Loader2 className="size-3.5 animate-spin" /> : <Pencil className="size-3.5" />}
                    {renaming ? "جارٍ إعادة التسمية..." : "تطبيق الاسم الجديد"}
                  </Button>
                </section>

                {/* Where Used Section */}
                <section className="space-y-2.5 rounded-xl border p-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-foreground">أين تُستخدم هذه الصورة في الموقع؟</h3>
                    <Badge variant={selected.usageCount > 0 ? "default" : "secondary"}>
                      {selected.usageCount} موضع
                    </Badge>
                  </div>
                  {selected.usages.length === 0 ? (
                    <p className="rounded-lg bg-muted/30 p-3 text-[11px] text-muted-foreground">
                      هذه الصورة غير مرتبطة حالياً بأي منتج أو شعار متجر، ويمكن حذفها بأمان.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {selected.usages.map((u, idx) => (
                        <li
                          key={`${u.kind}-${u.entityId || idx}-${u.role}`}
                          className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 p-2.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-foreground">{u.label}</div>
                            <div className="text-[11px] text-muted-foreground">{u.role}</div>
                          </div>
                          {u.href && (
                            <Link
                              href={u.href}
                              className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] font-medium text-primary hover:bg-muted"
                            >
                              فتح
                              <ExternalLink className="size-3" />
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Safe Delete Warning if in use */}
                {deleteConflictUsages && (
                  <Alert variant="destructive" className="space-y-2">
                    <ShieldAlert className="size-4" />
                    <AlertTitle className="text-xs font-bold">تحذير: الصورة مستخدمة حالياً!</AlertTitle>
                    <AlertDescription className="space-y-2 text-[11px]">
                      <p>
                        هذه الصورة مرتبطة بـ {deleteConflictUsages.length} موضع في المتجر. الحذف الإجباري سيمسح الملف من
                        Hostinger ويفك ارتباطها من تلك المواضع.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="destructive"
                          disabled={deleting}
                          onClick={() => void handleDelete(true)}
                        >
                          {deleting ? "جارٍ الحذف..." : "تأكيد الحذف وفك الارتباط"}
                        </Button>
                        <Button type="button" size="xs" variant="outline" onClick={() => setDeleteConflictUsages(null)}>
                          تراجع
                        </Button>
                      </div>
                    </AlertDescription>
                  </Alert>
                )}
              </div>

              <SheetFooter className="border-t bg-muted/20 px-5 py-3">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleting}
                  onClick={() => void handleDelete(false)}
                  className="w-full gap-1.5"
                >
                  {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                  {deleting ? "جارٍ الحذف..." : "حذف الصورة"}
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
      {/* Compress All Confirmation Dialog */}
      <Dialog open={compressDialogOpen} onOpenChange={setCompressDialogOpen}>
        <DialogContent size="sm" dir="rtl">
          <DialogHeader className="text-start">
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Minimize2 className="size-4 text-primary" />
              ضغط جميع الوسائط ({stats.totalCount} ملف)
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              الحجم الحالي: {formatBytes(stats.totalBytes)}
              {stats.gifCount > 0 ? ` · يتضمن ${stats.gifCount} ملف GIF متحرك` : ""}. يحوّل JPG/PNG وGIF المتحركة إلى
              WebP ويحدّث روابط المنتجات والشعار تلقائياً قبل حذف الملف القديم.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 text-xs">
            <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
              <div className="space-y-0.5">
                <Label htmlFor="compress-max-dim" className="cursor-pointer text-xs font-bold">
                  تصغير الصور الضخمة (حد أقصى 1600px)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  موصى به لتسريع الهاتف (مثال: 952 KB ← ~119 KB دون فقدان وضوح العرض).
                </p>
              </div>
              <Switch
                id="compress-max-dim"
                checked={compressMax1600}
                onCheckedChange={(v) => setCompressMax1600(Boolean(v))}
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold">جودة الضغط</Label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "اقتصادي (75%)", val: 75 },
                  { label: "متوازن (80%)", val: 80 },
                  { label: "عالي (88%)", val: 88 },
                ].map((q) => (
                  <Button
                    key={q.val}
                    type="button"
                    size="xs"
                    variant={compressQuality === q.val ? "default" : "outline"}
                    onClick={() => setCompressQuality(q.val)}
                  >
                    {q.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="button" onClick={() => void handleCompressAll()} className="gap-1.5">
              <Minimize2 className="size-3.5" />
              بدء الضغط
            </Button>
            <Button type="button" variant="outline" onClick={() => setCompressDialogOpen(false)}>
              إلغاء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
