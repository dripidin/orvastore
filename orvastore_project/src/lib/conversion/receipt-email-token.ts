/**
 * ORVA Store — Signed Post-Purchase Receipt & Marketing Email Opt-In Token (HMAC-SHA256)
 *
 * SERVER-ONLY MODULE.
 */

import crypto from "node:crypto";

function resolveReceiptEmailSecret(): string {
  const secret =
    process.env.UPSELL_HMAC_SECRET ||
    process.env.ADMIN_JWT_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    process.env.ADMIN_PASSWORD ||
    process.env.ORVA_ADMIN_PASSWORD;

  if (secret && secret.trim().length >= 16) {
    return `receipt_email:${secret.trim()}`;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("[Receipt Email Security]: Production secret required for HMAC receipt email tokens.");
  }

  return "orva-dev-receipt-email-hmac-secret-32c!!";
}

export interface ReceiptEmailTokenPayload {
  orderNumber: string;
  purpose: "receipt_email_optin";
  expMs: number;
}

export function signReceiptEmailToken(orderNumber: string, expiresMinutes = 30): string {
  const cleanOrderNumber = typeof orderNumber === "string" ? orderNumber.trim() : "";
  if (!cleanOrderNumber) {
    throw new Error("orderNumber is required to sign receipt email token");
  }
  const ttlMinutes = Math.max(5, Math.min(120, Math.floor(expiresMinutes)));
  const payload: ReceiptEmailTokenPayload = {
    orderNumber: cleanOrderNumber,
    purpose: "receipt_email_optin",
    expMs: Date.now() + ttlMinutes * 60_000,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", resolveReceiptEmailSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyReceiptEmailToken(token: string, expectedOrderNumber: string): ReceiptEmailTokenPayload | null {
  if (!token || !expectedOrderNumber) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", resolveReceiptEmailSecret()).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) {
    crypto.timingSafeEqual(expBuf, expBuf);
    return null;
  }
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as ReceiptEmailTokenPayload;
    if (
      !parsed ||
      parsed.purpose !== "receipt_email_optin" ||
      typeof parsed.orderNumber !== "string" ||
      parsed.orderNumber !== expectedOrderNumber.trim()
    ) {
      return null;
    }
    if (!Number.isFinite(parsed.expMs) || parsed.expMs < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
