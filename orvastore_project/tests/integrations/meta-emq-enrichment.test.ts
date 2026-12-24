import {
  getOrCreateVisitorId,
  readVisitorIdFromCookie,
  resolveCheckoutMetaIdentifiers,
} from "../../src/lib/analytics/attribution-tracker";
import { buildBrowserAdvancedMatchingPayload, buildMetaPixelHeadScript } from "../../src/lib/analytics/meta-pixel";
import {
  normalizeEmailForMeta,
  normalizePostalCodeForMeta,
  resolveAlgeriaGeoForMeta,
  transliterateArabicToLatin,
} from "../../src/lib/integrations/meta/algeria-geo-meta";
import { buildMetaUserData, sha256Hex } from "../../src/lib/integrations/meta/hashing";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

async function runTests() {
  let passed = 0;

  function verify(cond: boolean, label: string) {
    assert.ok(cond, label);
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${label}`);
  }

  const alger = resolveAlgeriaGeoForMeta({
    wilayaCode: 16,
    wilayaName: "الجزائر",
    communeName: "الجزائر الوسطى",
  });
  const biskra = resolveAlgeriaGeoForMeta({
    wilayaCode: 7,
    wilayaName: "بسكرة",
    communeName: "بسكرة",
  });
  verify(
    alger.cityFr === "algercentre" &&
      alger.stateFr === "alger" &&
      Boolean(alger.postalCode && /^\d{5}$/.test(alger.postalCode)) &&
      biskra.cityFr === "biskra" &&
      biskra.stateFr === "biskra" &&
      biskra.postalCode === "07000",
    "resolveAlgeriaGeoForMeta maps Arabic Algerian wilaya/commune to Roman cityFr, stateFr, and 5-digit postalCode",
  );

  verify(
    transliterateArabicToLatin("محمد") === "mohamed" &&
      transliterateArabicToLatin("بن علي") === "benali" &&
      normalizeEmailForMeta("  Test.User@Gmail.COM ") === "test.user@gmail.com" &&
      normalizeEmailForMeta("not-an-email") === "" &&
      normalizePostalCodeForMeta("٠٧-٠٠٠") === "07000",
    "Arabic transliteration, email normalization/validation, and Arabic-digit postal normalization work cleanly",
  );

  const sampleEmail = "buyer.dz@gmail.com";
  const sampleVisitor = "orvavid1234567890abcdef";
  const sampleOrder = "PACK1-998877";
  const rawFbclid = "IwZXh0bgNhZW0CMTAAAR0CaseSensitive_XYZ=";
  const rawFbc = `fb.1.1712248396000.${rawFbclid}`;
  const rawFbp = "fb.1.1712248396000.1234567890";

  const userData = buildMetaUserData({
    email: `  ${sampleEmail.toUpperCase()} `,
    phone: "0550 12 34 56",
    fullName: "محمد بن علي",
    wilayaCode: 7,
    wilaya: "07 - بسكرة",
    city: "بسكرة",
    country: "dz",
    visitorId: sampleVisitor,
    externalId: sampleOrder,
    fbp: rawFbp,
    fbc: rawFbc,
    fbclid: rawFbclid,
    clientIpAddress: "41.100.1.5, 2001:db8::1",
    clientUserAgent: "Mozilla/5.0 Android",
  });

  const isSha64 = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  verify(
    userData.em?.[0] === sha256Hex(sampleEmail) &&
      userData.ph?.[0] === sha256Hex("213550123456") &&
      userData.zp?.[0] === sha256Hex("07000") &&
      userData.country?.[0] === sha256Hex("dz") &&
      Boolean(userData.fn?.includes(sha256Hex("محمد")) && userData.fn?.includes(sha256Hex("mohamed"))) &&
      Boolean(userData.ln?.includes(sha256Hex("بنعلي"))) &&
      Boolean(userData.ct?.includes(sha256Hex("biskra")) && userData.ct?.includes(sha256Hex("بسكرة"))) &&
      Boolean(userData.st?.includes(sha256Hex("biskra")) && userData.st?.includes(sha256Hex("بسكرة"))) &&
      Boolean(
        userData.external_id?.includes(sha256Hex(sampleVisitor)) &&
          userData.external_id?.includes(sha256Hex(sampleOrder)),
      ) &&
      userData.client_ip_address === "2001:db8::1" &&
      userData.client_user_agent === "Mozilla/5.0 Android" &&
      userData.fbp === rawFbp &&
      userData.fbc === rawFbc,
    "buildMetaUserData sends hashed em, ph, zp, country, dual Arabic+Roman fn/ln/ct/st, external_id[vid,order], IPv6-preferred IP, and raw fbc",
  );

  for (const key of ["em", "ph", "fn", "ln", "ct", "st", "zp", "country", "external_id"] as const) {
    const arr = userData[key] ?? [];
    assert.ok(arr.length > 0 && arr.every(isSha64), `${key} must contain valid SHA-256 hashes only`);
  }
  verify(true, "All hashed user_data arrays contain valid 64-char lowercase hex SHA-256 digests only");

  const browserMatched = await buildBrowserAdvancedMatchingPayload({
    email: sampleEmail,
    phone: "0550 12 34 56",
    fullName: "محمد بن علي",
    wilayaCode: 7,
    wilaya: "بسكرة",
    city: "بسكرة",
    country: "dz",
    visitorId: sampleVisitor,
    orderNumber: sampleOrder,
  });
  verify(
    browserMatched.em === userData.em?.[0] &&
      browserMatched.ph === userData.ph?.[0] &&
      browserMatched.zp === userData.zp?.[0] &&
      browserMatched.country === userData.country?.[0] &&
      browserMatched.ct === sha256Hex("biskra") &&
      browserMatched.st === sha256Hex("biskra") &&
      browserMatched.external_id === sha256Hex(sampleVisitor),
    "Browser Advanced Matching SHA-256 hashes match Server CAPI identically",
  );

  const upperOrderMatched = await buildBrowserAdvancedMatchingPayload({
    orderNumber: "PACK1-613402",
    country: "dz",
  });
  const upperOrderServer = buildMetaUserData({
    externalId: "PACK1-613402",
    country: "dz",
  });
  verify(
    upperOrderMatched.external_id === upperOrderServer.external_id?.[0] &&
      upperOrderMatched.external_id === sha256Hex("PACK1-613402"),
    "Uppercase orderNumber external_id produces identical SHA-256 digest on browser and server",
  );

  const wilayaFallbackGeo = resolveAlgeriaGeoForMeta({
    wilayaCode: 7,
    wilayaName: "بسكرة",
    communeName: "بلدية غير موجودة",
  });
  verify(
    Boolean(wilayaFallbackGeo.postalCode && /^\d{5}$/.test(wilayaFallbackGeo.postalCode)),
    "resolveAlgeriaGeoForMeta provides 5-digit wilaya postalCode fallback when commune misses",
  );

  const headScript = buildMetaPixelHeadScript({
    pixelId: "1865890014396791",
    enabled: true,
    scope: "all",
    pages: [],
    usdToDzdRate: 280,
  });
  verify(
    headScript.includes("_orva_vid=") &&
      headScript.includes("initMatched = { country: 'dz' }") &&
      headScript.includes("window.fbq('init', pixelId, initMatched)") &&
      headScript.indexOf("window.fbq('init', pixelId, initMatched)") <
        headScript.indexOf("window.fbq('trackSingle', pixelId, 'PageView')"),
    "buildMetaPixelHeadScript initializes country + _orva_vid external_id before firing initial PageView",
  );

  let cookieWritten = "";
  const createdVid = getOrCreateVisitorId({
    cookieString: "",
    protocol: "https:",
    writeCookie: (header) => {
      cookieWritten = header;
    },
  });
  assert.ok(createdVid && cookieWritten.startsWith(`_orva_vid=${createdVid};`));
  const parsedVid = readVisitorIdFromCookie(`_orva_vid=${createdVid}; _fbp=${rawFbp}`);
  const checkoutIds = resolveCheckoutMetaIdentifiers({
    cookieString: `_orva_vid=${createdVid}; _fbp=${rawFbp}; _fbc=${rawFbc}`,
    storedAttribution: null,
  });
  verify(
    parsedVid === createdVid &&
      checkoutIds.visitorId === createdVid &&
      checkoutIds.fbc === rawFbc &&
      checkoutIds.fbp === rawFbp,
    "_orva_vid visitor cookie persists cleanly and flows through resolveCheckoutMetaIdentifiers",
  );

  const checkoutSrc = fs.readFileSync(path.join(process.cwd(), "src/app/actions/checkout.ts"), "utf8");
  const redirectBlockMatch = checkoutSrc.match(
    /function buildConfirmationRedirectUrl[\s\S]*?return `\/checkout\/confirmation\?\$\{searchParams\.toString\(\)\}`;/,
  );
  const redirectBlock = redirectBlockMatch?.[0] ?? "";
  verify(
    Boolean(redirectBlock) &&
      !redirectBlock.includes("customerEmail") &&
      !redirectBlock.includes("customerPhone") &&
      !redirectBlock.includes("customerName"),
    "buildConfirmationRedirectUrl stays strictly PII-free (no email, phone, or name in URL)",
  );

  console.log(`\nPASS: ${passed}/${passed} Meta EMQ enrichment checks succeeded.`);
}

runTests().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
