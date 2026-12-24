/**
 * Server-only wrapper around Meta's official `capi-param-builder-nodejs` SDK.
 */

import { ParamBuilder } from "capi-param-builder-nodejs";

import {
  extractFbclidFromMetaFbc,
  isMatchingMetaFbcClick,
  isValidMetaFbclid,
  isValidMetaFbp,
  validateMetaFbcPayload,
} from "./hashing";

export interface ResolveServerMetaParamsInput {
  host?: string | null;
  refererUrl?: string | null;
  cookies?: Record<string, string | undefined>;
  queryFbclid?: string | null;
  clientIp?: string | null;
}

export interface MetaCookieToSet {
  name: "_fbc" | "_fbp";
  value: string;
  maxAge: number;
}

export interface ResolvedServerMetaParams {
  fbc?: string;
  fbp?: string;
  fbclid?: string;
  source: "param_builder" | "cookie_fallback" | "none";
  cookiesToSet?: MetaCookieToSet[];
}

function sanitizeRefererForParamBuilder(rawReferer?: string | null): string | null {
  if (typeof rawReferer !== "string") return null;
  const trimmed = rawReferer.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const rawRefFbclid = parsed.searchParams.get("fbclid");
    if (rawRefFbclid !== null && !isValidMetaFbclid(rawRefFbclid)) {
      parsed.searchParams.delete("fbclid");
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveServerMetaParams(input: ResolveServerMetaParamsInput): ResolvedServerMetaParams {
  const rawCookieFbc = typeof input.cookies?._fbc === "string" ? input.cookies._fbc.trim() : "";
  const validCookieFbcCheck = validateMetaFbcPayload(rawCookieFbc);
  const validCookieFbc = validCookieFbcCheck.ok ? validCookieFbcCheck.value : undefined;
  const cookieFbclid = validCookieFbc ? extractFbclidFromMetaFbc(validCookieFbc) : undefined;

  const rawCookieFbp = typeof input.cookies?._fbp === "string" ? input.cookies._fbp.trim() : "";
  const validCookieFbp = isValidMetaFbp(rawCookieFbp) ? rawCookieFbp : undefined;

  const rawQueryFbclid = typeof input.queryFbclid === "string" ? input.queryFbclid.trim() : "";
  const validQueryFbclid = isValidMetaFbclid(rawQueryFbclid) ? rawQueryFbclid : undefined;

  const sanitizedCookies: Record<string, string> = {};
  if (validCookieFbc) sanitizedCookies._fbc = validCookieFbc;
  if (validCookieFbp) sanitizedCookies._fbp = validCookieFbp;

  const sanitizedQueries: Record<string, string> = {};
  if (validQueryFbclid) sanitizedQueries.fbclid = validQueryFbclid;

  const sanitizedReferer = sanitizeRefererForParamBuilder(input.refererUrl);
  const host = typeof input.host === "string" ? input.host.trim() : "";

  try {
    const builder = new ParamBuilder(host ? [host] : undefined);
    builder.processRequest(
      host,
      Object.keys(sanitizedQueries).length > 0 ? sanitizedQueries : null,
      Object.keys(sanitizedCookies).length > 0 ? sanitizedCookies : null,
      sanitizedReferer,
      typeof input.clientIp === "string" && input.clientIp.trim() ? input.clientIp.trim() : null,
    );

    const builderRawFbc = builder.getFbc();
    const builderFbcCheck = validateMetaFbcPayload(builderRawFbc);
    const builderFbc = builderFbcCheck.ok ? builderFbcCheck.value : undefined;

    const builderRawFbp = builder.getFbp();
    const builderFbp =
      typeof builderRawFbp === "string" && isValidMetaFbp(builderRawFbp.trim()) ? builderRawFbp.trim() : undefined;

    const fbc = validCookieFbc ?? builderFbc;
    const fbp = validCookieFbp ?? builderFbp;
    const fbclid = validQueryFbclid ?? cookieFbclid ?? (fbc ? extractFbclidFromMetaFbc(fbc) : undefined);

    const rawCookiesToSet = typeof builder.getCookiesToSet === "function" ? builder.getCookiesToSet() : [];
    const safeCookiesToSet: MetaCookieToSet[] = [];
    for (const c of rawCookiesToSet) {
      if (!c || typeof c.name !== "string" || typeof c.value !== "string") continue;
      const maxAge =
        typeof c.maxAge === "number" && Number.isFinite(c.maxAge) && c.maxAge > 0
          ? Math.floor(c.maxAge)
          : 90 * 24 * 60 * 60;
      const trimmedVal = c.value.trim();
      if (c.name === "_fbc" && !validCookieFbc) {
        const check = validateMetaFbcPayload(trimmedVal);
        if (check.ok) {
          const clickPart = extractFbclidFromMetaFbc(check.value);
          if (!validQueryFbclid || (clickPart && isMatchingMetaFbcClick(clickPart, validQueryFbclid))) {
            safeCookiesToSet.push({ name: "_fbc", value: check.value, maxAge });
          }
        }
      } else if (c.name === "_fbp" && !validCookieFbp && isValidMetaFbp(trimmedVal)) {
        safeCookiesToSet.push({ name: "_fbp", value: trimmedVal, maxAge });
      }
    }

    if (fbc && validQueryFbclid) {
      const fbcClick = extractFbclidFromMetaFbc(fbc);
      if (fbcClick && !isMatchingMetaFbcClick(fbcClick, validQueryFbclid)) {
        return {
          fbc: undefined,
          fbp,
          fbclid: validQueryFbclid,
          source: "param_builder",
          cookiesToSet: safeCookiesToSet.filter((c) => c.name === "_fbp"),
        };
      }
    }

    return {
      fbc,
      fbp,
      fbclid,
      source: fbc || fbp ? "param_builder" : "none",
      cookiesToSet: safeCookiesToSet,
    };
  } catch {
    const fallbackFbclid = cookieFbclid ?? validQueryFbclid;
    if (validCookieFbc && fallbackFbclid && cookieFbclid !== fallbackFbclid) {
      return {
        fbc: undefined,
        fbp: validCookieFbp,
        fbclid: fallbackFbclid,
        source: validCookieFbp ? "cookie_fallback" : "none",
      };
    }
    return {
      fbc: validCookieFbc,
      fbp: validCookieFbp,
      fbclid: fallbackFbclid,
      source: validCookieFbc || validCookieFbp ? "cookie_fallback" : "none",
    };
  }
}
