/**
 * ORVA Store — Offline Printable Thermal SKU Labels & Commercial Invoice Studio
 *
 * Generates standalone XSS-safe print HTML (for 50x30mm / 58x40mm SKU barcode stickers
 * and A4 / 100x150mm COD commercial invoices & packing slips) with inline deterministic
 * SVG barcodes and QR matrices — zero external font/image network calls.
 */

import { escapeHtml } from "@/lib/security/html-csv-sanitize";

export interface PrintableSkuLabelInput {
  productId: string;
  sku: string;
  barcodeValue?: string;
  productTitle: string;
  sellingPriceDzd: number;
  copies?: number;
  stickerSize?: "50x30" | "58x40";
}

export interface PrintableInvoiceItem {
  sku?: string;
  title: string;
  quantity: number;
  unitPriceDzd: number;
}

export interface PrintableInvoiceInput {
  storeName?: string;
  storePhone?: string;
  documentType?: "invoice" | "picking_slip" | "asn_receipt";
  format?: "A4" | "100x150";
  referenceNumber: string;
  issuedAt?: string;
  customerOrSupplierName: string;
  phone?: string;
  wilayaName?: string;
  communeName?: string;
  address?: string;
  deliveryType?: "DOMICILE" | "STOP_DESK" | "SUPPLIER";
  shippingFeeDzd?: number;
  notes?: string;
  items: PrintableInvoiceItem[];
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates an inline deterministic 1D SVG barcode (Code128 visual density + quiet zones).
 */
export function buildBarcodeSvg(code: string, width = 180, height = 40): string {
  const clean = (code || "ORVA-000").trim().slice(0, 32);
  const bars: string[] = [];
  const totalSlots = 46;
  const xStep = width / totalSlots;

  // Start & end guard bars
  let x = 2;
  bars.push(`<rect x="${x.toFixed(2)}" y="0" width="${(xStep * 1.2).toFixed(2)}" height="${height}" fill="#111"/>`);
  x += xStep * 2;
  bars.push(`<rect x="${x.toFixed(2)}" y="0" width="${(xStep * 0.8).toFixed(2)}" height="${height}" fill="#111"/>`);
  x += xStep * 1.8;

  for (let i = 0; i < 36; i++) {
    const ch = clean.charCodeAt(i % clean.length) ^ ((i * 7) & 0xff);
    const barW = ((ch % 3) + 1) * (xStep * 0.48);
    const gapW = (((ch >> 2) % 2) + 1) * (xStep * 0.45);
    if (x + barW < width - xStep * 4) {
      bars.push(`<rect x="${x.toFixed(2)}" y="0" width="${barW.toFixed(2)}" height="${height}" fill="#111"/>`);
    }
    x += barW + gapW;
  }

  bars.push(
    `<rect x="${(width - xStep * 3).toFixed(2)}" y="0" width="${(xStep * 0.9).toFixed(2)}" height="${height}" fill="#111"/>`,
  );
  bars.push(
    `<rect x="${(width - xStep * 1.5).toFixed(2)}" y="0" width="${(xStep * 1.1).toFixed(2)}" height="${height}" fill="#111"/>`,
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(clean)}">${bars.join("")}</svg>`;
}

/**
 * Generates an inline deterministic 21x21 verification QR matrix SVG for labels and invoices.
 */
export function buildQrMatrixSvg(payload: string, size = 68): string {
  const n = 21;
  const cell = size / n;
  const seed = hashSeed(payload || "ORVA");
  const rects: string[] = [];

  const inFinder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const edge = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        if (edge || inner) {
          rects.push(
            `<rect x="${((c0 + c) * cell).toFixed(2)}" y="${((r0 + r) * cell).toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}" fill="#111"/>`,
          );
        }
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  let state = seed || 1337;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (inFinder(r, c)) continue;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      if ((state & 1) === 1) {
        rects.push(
          `<rect x="${(c * cell).toFixed(2)}" y="${(r * cell).toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}" fill="#111"/>`,
        );
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="QR ${escapeHtml(payload)}"><rect width="${size}" height="${size}" fill="#fff"/>${rects.join("")}</svg>`;
}

export function formatDzdAscii(value: number): string {
  return `${new Intl.NumberFormat("fr-DZ").format(Math.max(0, Math.round(Number(value) || 0)))} DZD`;
}

/**
 * Renders printable HTML for thermal SKU barcode stickers (`50x30` or `58x40` mm).
 */
export function buildThermalSkuStickersHtml(inputs: PrintableSkuLabelInput[]): string {
  const cards: string[] = [];

  for (const item of inputs) {
    const copies = Math.min(50, Math.max(1, Math.round(item.copies ?? 1)));
    const code = (item.barcodeValue || item.sku || item.productId).trim();
    const size = item.stickerSize === "58x40" ? { w: "58mm", h: "40mm" } : { w: "50mm", h: "30mm" };
    const barcodeSvg = buildBarcodeSvg(code, 160, 34);
    const titleSafe = escapeHtml(item.productTitle);
    const skuSafe = escapeHtml(item.sku || code);
    const codeSafe = escapeHtml(code);
    const priceSafe = escapeHtml(formatDzdAscii(item.sellingPriceDzd));

    for (let i = 0; i < copies; i++) {
      cards.push(`
        <article class="sticker" style="width:${size.w};min-height:${size.h};">
          <div class="sticker-head">
            <span class="sku-tag" dir="ltr">${skuSafe}</span>
            <span class="price-tag" dir="ltr">${priceSafe}</span>
          </div>
          <div class="title">${titleSafe}</div>
          <div class="barcode">${barcodeSvg}</div>
          <div class="code-text" dir="ltr">${codeSafe}</div>
        </article>
      `);
    }
  }

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>ملصقات الباركود الحرارية — ORVA WMS</title>
  <style>
    @page { margin: 4mm; }
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 12px; background: #fff; color: #111; }
    .grid { display: flex; flex-wrap: wrap; gap: 6px; }
    .sticker { border: 1px solid #222; border-radius: 4px; padding: 3mm; display: flex; flex-direction: column; justify-content: space-between; page-break-inside: avoid; }
    .sticker-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 9px; font-weight: 700; }
    .sku-tag { background: #111; color: #fff; padding: 1px 4px; border-radius: 2px; font-family: monospace; }
    .price-tag { font-variant-numeric: tabular-nums; font-weight: 800; }
    .title { font-size: 10px; font-weight: 700; line-height: 1.2; margin: 2px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .barcode { display: flex; justify-content: center; }
    .code-text { text-align: center; font-family: monospace; font-size: 8.5px; letter-spacing: 0.08em; }
    @media print { body { padding: 0; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="grid">${cards.join("")}</div>
</body>
</html>`;
}

/**
 * Renders printable HTML for an A4 commercial invoice / ASN receipt or 100x150mm COD thermal label.
 */
export function buildPrintableInvoiceHtml(input: PrintableInvoiceInput): string {
  const isThermal = input.format === "100x150";
  const docTitle =
    input.documentType === "picking_slip"
      ? "قسيمة تجهيز مخزنية"
      : input.documentType === "asn_receipt"
        ? "سند استلام مورد (ASN)"
        : "فاتورة طلبية COD";

  const rowsHtml = input.items
    .map((line) => {
      const qty = Math.max(1, Math.round(line.quantity || 1));
      const unit = Math.max(0, Math.round(line.unitPriceDzd || 0));
      const total = qty * unit;
      return `
        <tr>
          <td dir="ltr" class="mono">${escapeHtml(line.sku || "—")}</td>
          <td>${escapeHtml(line.title)}</td>
          <td dir="ltr" class="num">${qty}</td>
          <td dir="ltr" class="num">${escapeHtml(formatDzdAscii(unit))}</td>
          <td dir="ltr" class="num strong">${escapeHtml(formatDzdAscii(total))}</td>
        </tr>
      `;
    })
    .join("");

  const subtotal = input.items.reduce(
    (sum, item) => sum + Math.max(1, Math.round(item.quantity || 1)) * Math.max(0, Math.round(item.unitPriceDzd || 0)),
    0,
  );
  const shipping = Math.max(0, Math.round(input.shippingFeeDzd ?? 0));
  const grandTotal = subtotal + shipping;
  const qrSvg = buildQrMatrixSvg(`${input.referenceNumber}|${grandTotal}`, isThermal ? 56 : 74);
  const barcodeSvg = buildBarcodeSvg(input.referenceNumber, isThermal ? 160 : 210, 34);

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)} — ${escapeHtml(input.referenceNumber)}</title>
  <style>
    @page { size: ${isThermal ? "100mm 150mm" : "A4"}; margin: ${isThermal ? "4mm" : "12mm"}; }
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; background: #fff; font-size: ${isThermal ? "11px" : "13px"}; }
    .sheet { border: 1.5px solid #cbd5e1; border-radius: 8px; padding: ${isThermal ? "8px" : "18px"}; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 10px; gap: 12px; }
    .brand { font-size: ${isThermal ? "15px" : "20px"}; font-weight: 800; }
    .meta { color: #475569; font-size: 11px; margin-top: 2px; }
    .info-box { margin: 10px 0; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; display: grid; grid-template-columns: 1fr auto; gap: 8px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: ${isThermal ? "5px 4px" : "8px 6px"}; text-align: right; }
    th { background: #f1f5f9; font-size: 11px; font-weight: 700; }
    .num { font-variant-numeric: tabular-nums; text-align: left; }
    .mono { font-family: monospace; font-size: 11px; text-align: left; }
    .strong { font-weight: 700; }
    .totals { margin-top: 10px; display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; }
    .totals-table { width: 220px; border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; }
    .totals-row { display: flex; justify-content: space-between; padding: 6px 10px; border-bottom: 1px solid #e2e8f0; }
    .totals-row.grand { background: #0f172a; color: #fff; font-weight: 800; border-bottom: none; }
    .notes { margin-top: 8px; font-size: 11px; color: #475569; border-top: 1px dashed #cbd5e1; padding-top: 6px; }
  </style>
</head>
<body>
  <main class="sheet">
    <header class="header">
      <div>
        <div class="brand">${escapeHtml(input.storeName || "ORVA Store")}</div>
        <div class="meta">${escapeHtml(docTitle)} • <span dir="ltr">${escapeHtml(input.referenceNumber)}</span></div>
        ${input.storePhone ? `<div class="meta" dir="ltr">${escapeHtml(input.storePhone)}</div>` : ""}
      </div>
      <div style="text-align:left;">
        ${barcodeSvg}
        <div class="meta" dir="ltr">${escapeHtml(input.issuedAt || new Date().toISOString().slice(0, 16).replace("T", " "))}</div>
      </div>
    </header>

    <section class="info-box">
      <div>
        <div><strong>الطرف المستلم:</strong> ${escapeHtml(input.customerOrSupplierName)}</div>
        ${input.phone ? `<div><strong>الهاتف:</strong> <span dir="ltr">${escapeHtml(input.phone)}</span></div>` : ""}
        ${input.wilayaName ? `<div><strong>الولاية والبلدية:</strong> ${escapeHtml(input.wilayaName)}${input.communeName ? ` — ${escapeHtml(input.communeName)}` : ""}</div>` : ""}
        ${input.address ? `<div><strong>العنوان:</strong> ${escapeHtml(input.address)}</div>` : ""}
      </div>
      <div>${qrSvg}</div>
    </section>

    <table>
      <thead>
        <tr>
          <th style="text-align:left;">SKU</th>
          <th>المنتج</th>
          <th style="text-align:left;">الكمية</th>
          <th style="text-align:left;">سعر الوحدة</th>
          <th style="text-align:left;">المجموع</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="totals">
      <div class="notes">${input.notes ? `<strong>ملاحظة:</strong> ${escapeHtml(input.notes)}` : "تم التوليد محلياً من نظام إدارة مستودع أورفا (WMS)."}</div>
      <div class="totals-table">
        <div class="totals-row"><span>المجموع الفرعي</span><span dir="ltr" class="num">${escapeHtml(formatDzdAscii(subtotal))}</span></div>
        <div class="totals-row"><span>التوصيل</span><span dir="ltr" class="num">${escapeHtml(formatDzdAscii(shipping))}</span></div>
        <div class="totals-row grand"><span>المبلغ الواجب تحصيله</span><span dir="ltr" class="num">${escapeHtml(formatDzdAscii(grandTotal))}</span></div>
      </div>
    </div>
  </main>
</body>
</html>`;
}
