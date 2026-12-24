import type { BehavioralSignals } from "@/lib/risk/contracts";

const DEVICE_STORAGE_KEY = "orva_device_id_v1";
const TTP_COOKIE_REGEX = /^[A-Za-z0-9_.-]{6,200}$/;

function simpleStringHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Reads or creates a stable privacy-safe storefront device identifier. */
export function getOrCreateStorefrontDeviceId(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const existing = window.localStorage?.getItem(DEVICE_STORAGE_KEY)?.trim();
    if (existing && /^[A-Za-z0-9_.:-]{8,128}$/.test(existing)) {
      return existing;
    }
  } catch {
    // Ignore restricted storage
  }

  const traits = [
    typeof navigator !== "undefined" ? navigator.language || "" : "",
    typeof screen !== "undefined" ? `${screen.width}x${screen.height}x${screen.colorDepth}` : "",
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "" : "",
  ].join("|");
  const traitHash = simpleStringHash(traits);
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  const generated = `dev_${traitHash}_${rand}`;

  try {
    window.localStorage?.setItem(DEVICE_STORAGE_KEY, generated);
  } catch {
    // Ignore storage quota / private mode
  }
  return generated;
}

/** Reads TikTok browser `_ttp` cookie safely if present. */
export function readTtpFromCookie(cookieString?: string): string | undefined {
  const source = cookieString ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return undefined;
  const match = source.match(/(?:^|;\s*)_ttp=([^;]+)/);
  if (!match) return undefined;
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return TTP_COOKIE_REGEX.test(decoded) ? decoded.slice(0, 255) : undefined;
  } catch {
    return undefined;
  }
}

/** Lightweight tracker recording genuine human form interaction vs bot/paste automation. */
export class StorefrontBehaviorTracker {
  private readonly mountedAtMs: number;
  private firstInteractionAtMs: number | null = null;
  private keystrokeCount = 0;
  private pointerOrScrollCount = 0;
  private namePasted = false;
  private phonePasted = false;
  private phoneChangeCount = 0;
  private lastPhoneSnapshot = "";

  constructor(nowMs = Date.now()) {
    this.mountedAtMs = nowMs;
  }

  recordFocus(nowMs = Date.now()): void {
    this.firstInteractionAtMs ??= nowMs;
  }

  recordKeystroke(nowMs = Date.now()): void {
    this.recordFocus(nowMs);
    this.keystrokeCount += 1;
  }

  recordPointerOrScroll(): void {
    this.pointerOrScrollCount += 1;
  }

  recordPaste(field: "name" | "phone", nowMs = Date.now()): void {
    this.recordFocus(nowMs);
    if (field === "name") this.namePasted = true;
    if (field === "phone") this.phonePasted = true;
  }

  recordPhoneValue(nextValue: string, nowMs = Date.now()): void {
    this.recordFocus(nowMs);
    const digits = nextValue.replace(/\D/g, "");
    // Only snapshot complete Algerian mobile numbers (10 digits: 05/06/07XXXXXXXX)
    // so normal key-by-key typing (digits 8 -> 9 -> 10) never increments phoneChangeCount.
    if (!/^0[567]\d{8}$/.test(digits) || digits === this.lastPhoneSnapshot) {
      return;
    }
    if (this.lastPhoneSnapshot) {
      // Ignore small typo fixes (1-2 digit edits); only count switching to a different phone number.
      let diffCount = 0;
      for (let i = 0; i < 10; i += 1) {
        if (digits[i] !== this.lastPhoneSnapshot[i]) diffCount += 1;
      }
      if (diffCount >= 3) {
        this.phoneChangeCount += 1;
      }
    }
    this.lastPhoneSnapshot = digits;
  }

  snapshot(extra?: { ttclid?: string; ttp?: string; nowMs?: number }): BehavioralSignals {
    const now = extra?.nowMs ?? Date.now();
    const pageDwellMs = Math.max(0, now - this.mountedAtMs);
    const formFillDurationMs =
      this.firstInteractionAtMs !== null ? Math.max(0, now - this.firstInteractionAtMs) : pageDwellMs;

    return {
      deviceId: getOrCreateStorefrontDeviceId(),
      formFillDurationMs,
      pageDwellMs,
      keystrokeCount: this.keystrokeCount,
      pointerOrScrollCount: this.pointerOrScrollCount,
      namePasted: this.namePasted,
      phonePasted: this.phonePasted,
      phoneChangeCount: this.phoneChangeCount,
      ttclid: extra?.ttclid,
      ttp: extra?.ttp ?? readTtpFromCookie(),
    };
  }
}
