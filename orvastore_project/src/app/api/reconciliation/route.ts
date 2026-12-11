import { type NextRequest, NextResponse } from "next/server";

import { verifyAdminSession } from "@/lib/auth/admin-auth";
import {
  COURIER_DZ_PROVIDERS,
  EcoTrackClient,
  getCourierProviderManager,
  listCourierConfigsPublic,
  loadCourierConfig,
} from "@/lib/couriers";
import { getDatabaseClient, isDatabaseConfigured } from "@/lib/db";
import { mapCourierStatusRich } from "@/lib/delivery/courier-status-mapper";
import { parseWilayaCode69 } from "@/lib/geo/algeria-69";
import {
  MAX_RECONCILIATION_FILE_BYTES,
  type ParsedCourierRow,
  parseCourierExcelBuffer,
} from "@/lib/reconciliation/excel-parser";
import {
  applyAuthoritativeCourierAutoHeal,
  type CourierBatchInput,
  getMemoryReconRuns,
  loadAllStoreOrdersForReconciliation,
  runMultiCourierReconciliation,
} from "@/lib/reconciliation/reconciliation-engine";
import { safePublicErrorMessage } from "@/lib/security/html-csv-sanitize";
import { readCompletedBlob } from "@/lib/uploads/chunk-store";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_FILES = 20;

/** Return the first defined string containing non-whitespace characters. */
function pickNonEmptyString(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

export async function runReconciliationGet() {
  const couriers = await listCourierConfigsPublic();
  let dbHistory: any[] = [];
  if (isDatabaseConfigured()) {
    try {
      const supabase = getDatabaseClient() as any;
      const { data, error } = await supabase
        .from("reconciliation_imports")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20);
      if (!error && Array.isArray(data)) dbHistory = data;
    } catch {
      dbHistory = [];
    }
  }

  return NextResponse.json({
    success: true,
    couriers,
    catalog: COURIER_DZ_PROVIDERS,
    history: dbHistory,
    recentRuns: getMemoryReconRuns().map((r) => ({
      runId: r.runId,
      createdAt: r.createdAt,
      couriersProcessed: r.couriersProcessed,
      counts: r.counts,
    })),
    latestRun: getMemoryReconRuns()[0] ?? null,
  });
}

export async function GET(request: NextRequest) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return runReconciliationGet();
}

export async function runReconciliationPost(request: NextRequest) {
  try {
    const contentType = request.headers.get("content-type") || "";

    // Mode 1: Multi-File Excel / CSV Upload (multipart/form-data)
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const files = formData.getAll("files").filter((f): f is File => f instanceof File);
      if (files.length === 0) {
        return NextResponse.json(
          { success: false, error: "يرجى إرفاق ملف Excel أو CSV واحد على الأقل" },
          { status: 400 },
        );
      }
      if (files.length > MAX_UPLOAD_FILES) {
        return NextResponse.json(
          { success: false, error: `الحد الأقصى لعدد الملفات في الدفعة الواحدة هو ${MAX_UPLOAD_FILES} ملفاً.` },
          { status: 400 },
        );
      }
      for (const file of files) {
        if (file.size <= 0) {
          return NextResponse.json({ success: false, error: `الملف "${file.name}" فارغ.` }, { status: 400 });
        }
        if (file.size > MAX_RECONCILIATION_FILE_BYTES) {
          return NextResponse.json(
            {
              success: false,
              error: `حجم الملف "${file.name}" يتجاوز الحد الأقصى المسموح (${Math.round(MAX_RECONCILIATION_FILE_BYTES / (1024 * 1024))} MB).`,
            },
            { status: 413 },
          );
        }
      }

      const metaRaw = String(formData.get("metadata") || "[]");
      let metaList: Array<{
        courierId?: string;
        courierName?: string;
        columnOverrides?: Record<string, string>;
      }> = [];
      try {
        const parsed = JSON.parse(metaRaw);
        if (Array.isArray(parsed)) metaList = parsed;
      } catch {
        metaList = [];
      }

      const includeStoreOnly = String(formData.get("includeStoreOnly") || "true") !== "false";
      const batches: CourierBatchInput[] = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const meta = metaList[i] || {};
        const courierName = String(
          meta.courierName || formData.get(`courierName_${i}`) || meta.courierId || `External Courier ${i + 1}`,
        ).trim();
        const courierId =
          String(meta.courierId || formData.get(`courierId_${i}`) || courierName)
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "") || `ext_${i + 1}`;

        const arrayBuf = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuf);
        const parsedFile = parseCourierExcelBuffer({
          buffer,
          fileName: file.name,
          courierId,
          courierName,
          columnOverrides: meta.columnOverrides,
        });

        batches.push({
          courierId,
          courierName,
          sourceType: "excel",
          fileName: parsedFile.fileName,
          fileHash: parsedFile.fileHash,
          fileSizeBytes: parsedFile.fileSizeBytes,
          dateRangeStart: parsedFile.dateRangeStart,
          dateRangeEnd: parsedFile.dateRangeEnd,
          rows: parsedFile.rows,
        });
      }

      const rawResult = await runMultiCourierReconciliation({ batches, includeStoreOnly });
      const autoHealEnabled = String(formData.get("autoHeal") || "true") !== "false";
      const healSummary = autoHealEnabled
        ? await applyAuthoritativeCourierAutoHeal(rawResult)
        : { summary: rawResult, healedCount: 0, priceHealedCount: 0, statusHealedCount: 0 };

      return NextResponse.json({
        success: true,
        result: healSummary.summary,
        healedCount: healSummary.healedCount,
        priceHealedCount: healSummary.priceHealedCount,
        statusHealedCount: healSummary.statusHealedCount,
      });
    }

    // Mode 2: staged Excel uploads that already resumed through /api/uploads, or a live API pull.
    const body = await request.json().catch(() => ({}));
    if (body.mode === "excel_staged") {
      const files = Array.isArray(body.files) ? body.files : [];
      if (files.length === 0) {
        return NextResponse.json(
          { success: false, error: "يرجى إرفاق ملف Excel أو CSV واحد على الأقل" },
          { status: 400 },
        );
      }
      if (files.length > MAX_UPLOAD_FILES) {
        return NextResponse.json(
          { success: false, error: `الحد الأقصى لعدد الملفات في الدفعة الواحدة هو ${MAX_UPLOAD_FILES} ملفاً.` },
          { status: 400 },
        );
      }
      const includeStoreOnly = body.includeStoreOnly !== false;
      const batches: CourierBatchInput[] = [];
      for (let i = 0; i < files.length; i++) {
        const entry = files[i] as { uploadId?: string; courierId?: string; courierName?: string; fileName?: string };
        const loaded = await readCompletedBlob(String(entry.uploadId ?? ""));
        if (!loaded) {
          return NextResponse.json(
            { success: false, error: "أحد الملفات لم يكتمل رفعه بعد. أعد المحاولة من بطاقة الملف." },
            { status: 400 },
          );
        }
        if (loaded.bytes.length > MAX_RECONCILIATION_FILE_BYTES) {
          return NextResponse.json(
            { success: false, error: `حجم الملف "${loaded.meta.fileName}" يتجاوز الحد الأقصى المسموح.` },
            { status: 413 },
          );
        }
        const courierName = pickNonEmptyString(entry.courierName, entry.courierId) ?? `External Courier ${i + 1}`;
        const courierId =
          (pickNonEmptyString(entry.courierId) ?? courierName)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "") || `ext_${i + 1}`;
        const parsedFile = parseCourierExcelBuffer({
          buffer: loaded.bytes,
          fileName: pickNonEmptyString(loaded.meta.fileName, entry.fileName) ?? "upload.xlsx",
          courierId,
          courierName,
        });
        batches.push({
          courierId,
          courierName,
          sourceType: "excel",
          fileName: parsedFile.fileName,
          fileHash: parsedFile.fileHash,
          fileSizeBytes: parsedFile.fileSizeBytes,
          dateRangeStart: parsedFile.dateRangeStart,
          dateRangeEnd: parsedFile.dateRangeEnd,
          rows: parsedFile.rows,
        });
      }
      const rawResult = await runMultiCourierReconciliation({ batches, includeStoreOnly });
      const healSummary =
        body.autoHeal === false
          ? { summary: rawResult, healedCount: 0, priceHealedCount: 0, statusHealedCount: 0 }
          : await applyAuthoritativeCourierAutoHeal(rawResult);
      return NextResponse.json({
        success: true,
        result: healSummary.summary,
        healedCount: healSummary.healedCount,
        priceHealedCount: healSummary.priceHealedCount,
        statusHealedCount: healSummary.statusHealedCount,
      });
    }

    const courierIds: string[] = Array.isArray(body.courierIds)
      ? body.courierIds.map((c: unknown) => String(c).trim().toLowerCase()).filter(Boolean)
      : body.courierId
        ? [String(body.courierId).trim().toLowerCase()]
        : ["redex"];

    const startDate = typeof body.startDate === "string" ? body.startDate : undefined;
    const endDate = typeof body.endDate === "string" ? body.endDate : undefined;
    const includeStoreOnly = body.includeStoreOnly !== false;
    const batches: CourierBatchInput[] = [];
    const manager = getCourierProviderManager();

    for (const cid of courierIds) {
      const cfg = await loadCourierConfig(cid);
      const { provider, credentials } = await manager.resolveConfiguredProvider(cid);
      let extRows: ParsedCourierRow[] = [];

      if (cfg?.family === "ecotrack" || cid === "redex") {
        const client = new EcoTrackClient({
          courierId: cfg?.id ?? cid,
          baseUrl: cfg?.baseUrl,
          token: cfg?.apiToken,
        });
        const res = await client.getAllOrdersPaginated({
          startDate,
          endDate,
          maxPages: Number(body.maxPages ?? 8),
        });
        if (!res.success) {
          return NextResponse.json(
            { success: false, error: res.error ?? `تعذر سحب الطلبيات من ${cfg?.nameAr ?? cid}` },
            { status: 502 },
          );
        }
        extRows = res.orders.map((o, idx) => {
          const rich = mapCourierStatusRich(o.status);
          const phoneDigits = String(o.phone || "").replace(/[^\d]/g, "");
          return {
            rowIndex: idx + 1,
            courierId: cid,
            courierName: cfg?.nameAr ?? cfg?.name ?? cid,
            sourceFileName: `API:${cid}`,
            trackingCode: o.tracking.toUpperCase(),
            reference: o.reference || "",
            boutique: o.boutique || "",
            customerName: o.client || "زبون",
            customerPhone: o.phone || "",
            customerPhoneTail9: phoneDigits.slice(-9),
            customerPhone2: o.phone2 || "",
            wilayaRaw: o.wilayaName || (o.wilayaId ? String(o.wilayaId) : ""),
            wilayaCode: o.wilayaId || parseWilayaCode69(o.wilayaName),
            commune: o.commune || "",
            address: o.address || "",
            montantDzd: Number(o.montant || 0),
            productName: "",
            rawStatus: o.status,
            normalizedStatus: rich.normalizedStatus,
            mappedStoreStatus: rich.orderStatus,
            financialStatus: o.financialStatus || "",
            deliveryFeeDzd: Number(o.deliveryFee || 0),
            returnFeeDzd: o.returnFee ?? null,
            stopDesk: o.stopDesk,
            remarksSummary: o.remarksSummary,
            driverName: o.driverName || "",
            driverPhone: o.driverPhone || "",
            createdAt: o.createdAt || null,
            updatedAt: o.updatedAt || null,
            lastUpdatedAt: o.lastUpdatedAt || o.updatedAt || null,
            rawRow: (o.raw as Record<string, unknown>) ?? {},
          };
        });

        // Probe archived tracked store orders assigned to this courier if missing from paginated get/orders
        const fetchedTrackings = new Set(extRows.map((r) => r.trackingCode).filter(Boolean));
        const storeOrdersForCourier = await loadAllStoreOrdersForReconciliation();
        const missingTrackedOrders = storeOrdersForCourier.filter((ord) => {
          const ordCourier = (ord.courierId || (ord.inRedex || ord.redexTrackingCode ? "redex" : "")).toLowerCase();
          const trk = (ord.redexTrackingCode || ord.redexTrackingId || "").trim().toUpperCase();
          return ordCourier === cid && trk.length > 0 && !fetchedTrackings.has(trk);
        });
        if (missingTrackedOrders.length > 0) {
          const missingCodes = missingTrackedOrders
            .map((o) => String(o.redexTrackingCode || o.redexTrackingId).trim())
            .slice(0, 100);
          const bulkMissing = await client.getBulkOrdersStatus(missingCodes, "all");
          if (bulkMissing.success && bulkMissing.data) {
            for (const ord of missingTrackedOrders) {
              const code = String(ord.redexTrackingCode || ord.redexTrackingId).trim();
              const detail = bulkMissing.data[code];
              if (!detail || typeof detail !== "object") continue;
              const acts = Array.isArray(detail.activity) ? detail.activity : [];
              const lastAct = acts[acts.length - 1];
              const resolvedStatus = String(lastAct?.status || detail.last_status || detail.status || "").trim();
              if (!resolvedStatus) continue;
              const rich = mapCourierStatusRich(resolvedStatus);
              extRows.push({
                rowIndex: extRows.length + 1,
                courierId: cid,
                courierName: cfg?.nameAr ?? cfg?.name ?? cid,
                sourceFileName: `API:${cid}:status`,
                trackingCode: code.toUpperCase(),
                reference: ord.id,
                boutique: "ORVA Store",
                customerName: ord.customer || "زبون",
                customerPhone: ord.phone || "",
                customerPhoneTail9: String(ord.phone || "")
                  .replace(/[^\d]/g, "")
                  .slice(-9),
                customerPhone2: "",
                wilayaRaw: ord.wilaya || "",
                wilayaCode: parseWilayaCode69(ord.wilaya),
                commune: ord.commune || "",
                address: "",
                montantDzd: Number(ord.grandTotalDzd ?? ord.priceDzd ?? 0),
                productName: ord.productName || "",
                rawStatus: resolvedStatus,
                normalizedStatus: rich.normalizedStatus,
                mappedStoreStatus: rich.orderStatus,
                financialStatus: rich.financialStage !== "none" ? resolvedStatus : "",
                deliveryFeeDzd: Number(ord.shippingDzd ?? 0),
                returnFeeDzd: ord.returnFeeDzd ?? null,
                stopDesk: false,
                driverName: detail.driver || [...acts].reverse().find((a: any) => a?.driver)?.driver || "",
                driverPhone: detail.driver_phone ? String(detail.driver_phone) : "",
                createdAt: ord.createdAt || null,
                updatedAt: lastAct?.date ? `${lastAct.date} ${lastAct.time || ""}`.trim() : null,
                rawRow: detail,
              });
            }
          }
        }
      } else if (provider.getOrders) {
        const res = await provider.getOrders({ page: 1, startDate, endDate }, credentials);
        if (res.success) {
          extRows = res.orders.map((o, idx) => {
            const rich = mapCourierStatusRich(o.status);
            const phoneDigits = String(o.phone || "").replace(/[^\d]/g, "");
            return {
              rowIndex: idx + 1,
              courierId: cid,
              courierName: cfg?.nameAr ?? provider.name,
              sourceFileName: `API:${cid}`,
              trackingCode: o.tracking.toUpperCase(),
              reference: o.reference || "",
              boutique: o.boutique || "",
              customerName: o.client || "زبون",
              customerPhone: o.phone || "",
              customerPhoneTail9: phoneDigits.slice(-9),
              customerPhone2: o.phone2 || "",
              wilayaRaw: o.wilayaName || "",
              wilayaCode: o.wilayaId || parseWilayaCode69(o.wilayaName),
              commune: o.commune || "",
              address: o.address || "",
              montantDzd: Number(o.montant || 0),
              productName: "",
              rawStatus: o.status,
              normalizedStatus: rich.normalizedStatus,
              mappedStoreStatus: rich.orderStatus,
              financialStatus: o.financialStatus || "",
              deliveryFeeDzd: Number(o.deliveryFee || 0),
              returnFeeDzd: o.returnFee ?? null,
              driverName: o.driverName || "",
              driverPhone: o.driverPhone || "",
              createdAt: o.createdAt || null,
              updatedAt: o.updatedAt || null,
              rawRow: (o.raw as Record<string, unknown>) ?? {},
            };
          });
        }
      }

      batches.push({
        courierId: cid,
        courierName: cfg?.nameAr ?? cfg?.name ?? provider.name,
        sourceType: "api",
        rows: extRows,
      });
    }

    const rawResult = await runMultiCourierReconciliation({ batches, includeStoreOnly });
    const autoHealEnabled = body.autoHeal !== false;
    const healSummary = autoHealEnabled
      ? await applyAuthoritativeCourierAutoHeal(rawResult)
      : { summary: rawResult, healedCount: 0, priceHealedCount: 0, statusHealedCount: 0 };

    return NextResponse.json({
      success: true,
      result: healSummary.summary,
      healedCount: healSummary.healedCount,
      priceHealedCount: healSummary.priceHealedCount,
      statusHealedCount: healSummary.statusHealedCount,
    });
  } catch (err: any) {
    console.error("[API /api/reconciliation] POST error:", err);
    return NextResponse.json(
      { success: false, error: safePublicErrorMessage(err, "حدث خطأ أثناء معالجة المطابقة") },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!(await verifyAdminSession(request))) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  return runReconciliationPost(request);
}
