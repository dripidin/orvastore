import { NextRequest } from "next/server";

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpFallbackPath = path.join(os.tmpdir(), `orva-confirm-team-test-${Date.now()}.json`);
process.env.ORVA_FALLBACK_ORDERS_PATH = tmpFallbackPath;

import { GET as adminSettingsGet } from "../../src/app/api/admin-settings/route";
import { GET as staffOrdersGet, POST as staffOrdersPost } from "../../src/app/api/confirm-desk/orders/route";
import { GET as productsGet } from "../../src/app/api/store-products/route";
import { GET as orderMentionGet } from "../../src/app/api/team/confirmation/orders-mention/route";
import { GET as teamGet, POST as teamPost } from "../../src/app/api/team/confirmation/route";
import { generateSessionToken, SESSION_COOKIE_NAME } from "../../src/lib/auth/admin-auth";
import {
  __testResetStaffAuthSecurityState,
  readStaffSession,
  STAFF_COOKIE,
  signStaffSession,
} from "../../src/lib/auth/staff-auth";
import { __testResetDatabaseInstance, __testSetDatabaseClient } from "../../src/lib/db";
import { saveAllFallbackOrders } from "../../src/lib/orders-store";
import {
  __testResetConfirmationTeamMemory,
  maskPhoneNumber,
  pushStaffOrderToCourier,
  syncStaffOrderTracking,
} from "../../src/lib/team/confirmation-team";
import {
  extractOrderMentionCodes,
  findActiveMentionQuery,
  parseMessageWithOrderMentions,
} from "../../src/lib/team/order-mentions";

function makeReq(
  url: string,
  opts?: { method?: string; cookie?: string; body?: unknown; origin?: string; headers?: Record<string, string> },
) {
  const headers = new Headers({
    host: "localhost:3000",
    origin: opts?.origin ?? "http://localhost:3000",
    ...(opts?.headers ?? {}),
  });
  if (opts?.cookie) headers.set("cookie", opts.cookie);
  if (opts?.body !== undefined) headers.set("content-type", "application/json");

  return new NextRequest(url, {
    method: opts?.method ?? "GET",
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

async function run() {
  console.log("Running Confirmation Team Auth, Phone Masking & Idempotent KPI Security Suite...");
  __testResetConfirmationTeamMemory();
  __testResetStaffAuthSecurityState();
  __testSetDatabaseClient({
    from: (table: string) => ({
      select: () => {
        const orderPayload = {
          data:
            table === "products"
              ? [
                  {
                    id: "prod-1",
                    name: "منتج أورفا التجريبي",
                    name_fr: null,
                    slug: "orva-demo-pack",
                    sku: "ORV-PK-1",
                    short_description: "وصف قصير",
                    description: "وصف كامل",
                    base_price: 5400,
                    original_price: 6800,
                    status: "PUBLISHED",
                    is_featured: true,
                    stock_quantity: 20,
                    metadata: { purchaseCost: 900, marketingCostPerOrder: 300 },
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  },
                ]
              : [],
          error: null,
        };
        return {
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
          or: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
          in: async () => ({
            data:
              table === "product_private"
                ? [{ product_id: "prod-1", purchase_cost: 900, marketing_cost_per_order: 300 }]
                : [],
            error: null,
          }),
          order: () =>
            Object.assign(Promise.resolve(orderPayload), {
              limit: async () => ({ data: [], error: null }),
            }),
        };
      },
      update: () => ({
        or: async () => ({ data: null, error: null }),
      }),
      upsert: async () => ({ data: null, error: null }),
    }),
  });

  saveAllFallbackOrders([
    {
      id: "ord-team-1",
      orderNumber: "ORV-TEAM-001",
      customerName: "سليم بن عيسى",
      customerPhone: "0550887799",
      customerPhone2: null,
      wilayaCode: 16,
      wilayaName: "الجزائر",
      communeName: "حيدرة",
      deliveryType: "DOMICILE",
      deliveryAddress: "شارع ديدوش مراد",
      packId: "PACK1",
      productName: "باقة المحترفين",
      productPrice: 4950,
      shippingFee: 500,
      totalPayable: 5450,
      status: "PENDING",
      originHub: "BISKRA_07",
      createdAt: new Date().toISOString(),
    },
  ]);

  try {
    // 1. Domain separation & fail-closed production secret check
    assert.equal(maskPhoneNumber("0550887799"), "055•••••99");
    const adminToken = generateSessionToken("test-admin-sid");
    const adminSpoofAsStaffReq = makeReq("http://localhost:3000/api/team/confirmation", {
      cookie: `${STAFF_COOKIE}=${adminToken}`,
    });
    assert.equal(readStaffSession(adminSpoofAsStaffReq), null, "Admin token must never validate as Staff token");

    const prevNodeEnv = process.env.NODE_ENV;
    const prevStaffSecret = process.env.STAFF_JWT_SECRET;
    const prevAdminSecret = process.env.ADMIN_JWT_SECRET;
    const prevAdminPass = process.env.ADMIN_PASSWORD;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.STAFF_JWT_SECRET;
      delete process.env.ADMIN_JWT_SECRET;
      delete process.env.ADMIN_PASSWORD;
      assert.throws(() => signStaffSession("m1"), /FATAL SECURITY EXCEPTION/);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevStaffSecret !== undefined) process.env.STAFF_JWT_SECRET = prevStaffSecret;
      if (prevAdminSecret !== undefined) process.env.ADMIN_JWT_SECRET = prevAdminSecret;
      if (prevAdminPass !== undefined) process.env.ADMIN_PASSWORD = prevAdminPass;
    }

    // 2. Unauthenticated member creation is blocked (403), including spoofed x-orva-demo-session in production
    const unauthCreate = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        body: { action: "create", name: "سارة", username: "sara_conf", password: "Password123" },
      }),
    );
    assert.equal(unauthCreate.status, 403);

    const savedEnv2 = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      const prodDemoSpoof = await teamPost(
        makeReq("http://localhost:3000/api/team/confirmation", {
          method: "POST",
          headers: { "x-orva-demo-session": "1" },
          body: { action: "create", name: "سارة", username: "sara_spoof", password: "Password123" },
        }),
      );
      assert.equal(prodDemoSpoof.status, 403, "x-orva-demo-session MUST be rejected in production");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = savedEnv2;
    }

    // 3. Admin creates member; duplicate username returns clean 409 (not 500)
    const adminCookie = `${SESSION_COOKIE_NAME}=${adminToken}`;
    const createRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: adminCookie,
        body: { action: "create", name: "سارة تأكيد", username: "sara_conf", password: "Password123" },
      }),
    );
    assert.equal(createRes.status, 200);
    const createdMember = (await createRes.json()).member;
    assert.ok(createdMember?.id, "Expected created member id");

    const dupRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: adminCookie,
        body: { action: "create", name: "سارة 2", username: "sara_conf", password: "Password123" },
      }),
    );
    assert.equal(dupRes.status, 409, "Duplicate username must return 409 instead of crashing");

    // 4. Staff login issues orva_staff_session, which CANNOT access Admin Settings (401)
    const loginRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        body: { action: "login", username: "sara_conf", password: "Password123" },
      }),
    );
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    const match = setCookie.match(/orva_staff_session=([^;]+)/);
    assert.ok(match?.[1], "Expected orva_staff_session cookie");
    const staffCookie = `${STAFF_COOKIE}=${match?.[1]}`;

    const staffHitAdmin = await adminSettingsGet(
      makeReq("http://localhost:3000/api/admin-settings", { cookie: staffCookie }),
    );
    assert.equal(staffHitAdmin.status, 401, "Staff cookie must be rejected by Admin endpoints");

    // 5. Staff queue masks phone before reveal and hides Admin KPI array
    const queueBefore = await (
      await teamGet(makeReq("http://localhost:3000/api/team/confirmation?view=queue", { cookie: staffCookie }))
    ).json();
    assert.equal(queueBefore.success, true);
    assert.equal("kpi" in queueBefore, false, "Staff response must never expose Admin KPIs");
    assert.equal(queueBefore.orders[0].phone, "055•••••99", "Phone must be masked before reveal");
    assert.equal(queueBefore.orders[0].phoneRevealed, false);

    // 5b. Mention endpoint must also keep phone masked before reveal
    const mentionBeforeRevealRes = await orderMentionGet(
      makeReq("http://localhost:3000/api/team/confirmation/orders-mention?actor=staff&q=ORV&ids=ORV-TEAM-001", {
        cookie: staffCookie,
      }),
    );
    assert.equal(mentionBeforeRevealRes.status, 200);
    const mentionBeforeReveal = await mentionBeforeRevealRes.json();
    assert.equal(mentionBeforeReveal.byCode["ORV-TEAM-001"]?.phoneRevealed, false);
    assert.ok(
      mentionBeforeReveal.byCode["ORV-TEAM-001"]?.phone.includes("••"),
      "Mention DTO phone must stay masked before reveal",
    );

    // 6. Reveal phone twice -> idempotent reveal count = 1, returns real phone
    for (let i = 0; i < 2; i++) {
      const revRes = await (
        await teamPost(
          makeReq("http://localhost:3000/api/team/confirmation", {
            method: "POST",
            cookie: staffCookie,
            body: { action: "reveal", orderId: "ORV-TEAM-001" },
          }),
        )
      ).json();
      assert.equal(revRes.success, true);
      assert.equal(revRes.phone, "0550887799");
    }

    // 7. Invalid outcome rejected (400); repeated outcomes upsert cleanly without inflating KPIs
    const badOutcome = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: staffCookie,
        body: { action: "outcome", orderId: "ORV-TEAM-001", outcome: "hacked_status" },
      }),
    );
    assert.equal(badOutcome.status, 400);

    await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: staffCookie,
        body: { action: "outcome", orderId: "ORV-TEAM-001", outcome: "no_answer" },
      }),
    );
    await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: staffCookie,
        body: { action: "outcome", orderId: "ORV-TEAM-001", outcome: "confirmed" },
      }),
    );

    const adminView = await (
      await teamGet(makeReq("http://localhost:3000/api/team/confirmation", { cookie: adminCookie }))
    ).json();
    assert.equal(adminView.kpi[0].revealed, 1, "Idempotent reveal count must stay 1");
    assert.equal(adminView.kpi[0].confirmed, 1, "Outcome upserted to confirmed = 1");
    assert.equal(adminView.kpi[0].noAnswer, 0, "Previous no_answer overwritten cleanly on same order");
    assert.equal(adminView.kpi[0].confirmationRate, 100);

    // 8. Isolated /api/confirm-desk/orders/ & /api/store-products/ access for active staff (zero private margins)
    const deskRes = await staffOrdersGet(
      makeReq("http://localhost:3000/api/confirm-desk/orders", { cookie: staffCookie }),
    );
    assert.equal(deskRes.status, 200);
    const deskJson = await deskRes.json();
    assert.equal(deskJson.success, true);
    assert.ok(Array.isArray(deskJson.orders) && deskJson.orders.length > 0);

    const remarkRes = await staffOrdersPost(
      makeReq("http://localhost:3000/api/confirm-desk/orders", {
        method: "POST",
        cookie: staffCookie,
        body: { action: "add_remark", orderId: "ORV-TEAM-001", text: "توصيل مسائي" },
      }),
    );
    assert.equal(remarkRes.status, 200);

    const staffProductsRes = await productsGet(
      makeReq("http://localhost:3000/api/store-products", { cookie: staffCookie }),
    );
    assert.equal(staffProductsRes.status, 200);
    const staffProductsJson = await staffProductsRes.json();
    assert.equal(staffProductsJson.success, true);
    assert.ok(Array.isArray(staffProductsJson.data) && staffProductsJson.data.length > 0);
    for (const p of staffProductsJson.data) {
      assert.equal(p.sellingPrice, 5400);
      assert.equal("purchaseCost" in p, false, "Staff product DTO must hide private purchaseCost");
      assert.equal("marketingCostPerOrder" in p, false, "Staff product DTO must hide marketingCostPerOrder");
    }

    // 9. Immediate revocation when Admin deactivates a member -> 401 right away
    const suspendRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: adminCookie,
        body: { actor: "admin", action: "active", id: createdMember.id, active: false },
      }),
    );
    assert.equal(suspendRes.status, 200);

    const revokedDeskRes = await staffOrdersGet(
      makeReq("http://localhost:3000/api/confirm-desk/orders", { cookie: staffCookie }),
    );
    assert.equal(
      revokedDeskRes.status,
      401,
      "Deactivated member must immediately receive 401 on /api/confirm-desk/orders/",
    );

    const revokedChatRes = await teamGet(
      makeReq("http://localhost:3000/api/team/confirmation?actor=staff", { cookie: staffCookie }),
    );
    assert.equal(
      revokedChatRes.status,
      401,
      "Deactivated member must immediately receive 401 on /api/team/confirmation/?actor=staff",
    );

    const revokedMentionRes = await orderMentionGet(
      makeReq("http://localhost:3000/api/team/confirmation/orders-mention?actor=staff&q=ORV", {
        cookie: staffCookie,
      }),
    );
    assert.equal(
      revokedMentionRes.status,
      401,
      "Deactivated member must immediately receive 401 on /api/team/confirmation/orders-mention/?actor=staff",
    );

    // 10. Reactivate & verify pre-deactivation staff token stays revoked while post-reactivation login works
    await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: adminCookie,
        body: { actor: "admin", action: "active", id: createdMember.id, active: true },
      }),
    );
    const oldTokenAfterReactivate = await staffOrdersGet(
      makeReq("http://localhost:3000/api/confirm-desk/orders", { cookie: staffCookie }),
    );
    assert.equal(
      oldTokenAfterReactivate.status,
      401,
      "Pre-deactivation orva_staff_session cookie MUST remain rejected (401) after reactivation",
    );
    const reLoginRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        body: { actor: "staff", action: "login", username: "sara_conf", password: "Password123" },
      }),
    );
    assert.equal(reLoginRes.status, 200, "Post-reactivation login must succeed (200)");
    const reCookieMatch = (reLoginRes.headers.get("set-cookie") || "").match(/orva_staff_session=([^;]+)/);
    assert.ok(reCookieMatch?.[1]);
    const activeStaffCookie = `${STAFF_COOKIE}=${reCookieMatch?.[1]}`;
    const stillOldAfterRelogin = await staffOrdersGet(
      makeReq("http://localhost:3000/api/confirm-desk/orders", { cookie: staffCookie }),
    );
    assert.equal(
      stillOldAfterRelogin.status,
      401,
      "Pre-deactivation token MUST stay 401 even after member logs in again",
    );
    const bothCookies = `${adminCookie}; ${activeStaffCookie}`;

    const staffMsgRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: bothCookies,
        body: { actor: "staff", action: "message", body: "مرحبا من المؤكد في نفس المتصفح" },
      }),
    );
    assert.equal(staffMsgRes.status, 200);

    const adminMsgRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: bothCookies,
        body: { actor: "admin", action: "message", memberId: createdMember.id, body: "رد الإدارة في نفس المتصفح" },
      }),
    );
    assert.equal(adminMsgRes.status, 200);

    const adminReadDual = await (
      await teamGet(makeReq("http://localhost:3000/api/team/confirmation?actor=admin", { cookie: bothCookies }))
    ).json();
    assert.equal(adminReadDual.role, "admin");
    assert.ok(adminReadDual.messages.some((m: { body: string }) => m.body === "مرحبا من المؤكد في نفس المتصفح"));

    const staffReadDual = await (
      await teamGet(makeReq("http://localhost:3000/api/team/confirmation?actor=staff", { cookie: bothCookies }))
    ).json();
    assert.equal(staffReadDual.role, "confirmer");
    assert.ok(staffReadDual.messages.some((m: { body: string }) => m.body === "رد الإدارة في نفس المتصفح"));

    // 10b. Smart @ order mention parser & authenticated mention search/hydration security
    assert.deepEqual(
      extractOrderMentionCodes("يرجى مراجعة @ORV-TEAM-001 وإبلاغ user@mail-host.com و@sara_conf مع @pack1-22"),
      ["ORV-TEAM-001", "PACK1-22"],
    );
    const parsedSegments = parseMessageWithOrderMentions("طلب @ORV-TEAM-001 جاهز");
    assert.equal(parsedSegments.filter((s) => s.type === "mention").length, 1);
    assert.deepEqual(findActiveMentionQuery("راجع @ORV-T", 11), {
      query: "ORV-T",
      startIndex: 5,
      endIndex: 11,
    });
    assert.equal(findActiveMentionQuery("mail@domain", 11), null);

    const unauthMention = await orderMentionGet(
      makeReq("http://localhost:3000/api/team/confirmation/orders-mention?actor=staff&q=ORV"),
    );
    assert.equal(unauthMention.status, 401);

    const staffMentionRes = await orderMentionGet(
      makeReq("http://localhost:3000/api/team/confirmation/orders-mention?actor=staff&q=ORV&ids=ORV-TEAM-001", {
        cookie: bothCookies,
      }),
    );
    assert.equal(staffMentionRes.status, 200);
    const staffMentionJson = await staffMentionRes.json();
    assert.equal(staffMentionJson.role, "confirmer");
    assert.ok(staffMentionJson.orders.some((o: { orderNumber: string }) => o.orderNumber === "ORV-TEAM-001"));
    assert.equal(staffMentionJson.byCode["ORV-TEAM-001"]?.phone, "0550887799");
    assert.equal("purchaseCost" in (staffMentionJson.orders[0] ?? {}), false);

    const adminMentionRes = await orderMentionGet(
      makeReq("http://localhost:3000/api/team/confirmation/orders-mention?actor=admin&ids=ORV-TEAM-001", {
        cookie: bothCookies,
      }),
    );
    assert.equal(adminMentionRes.status, 200);
    const adminMentionJson = await adminMentionRes.json();
    assert.equal(adminMentionJson.role, "admin");
    assert.equal(adminMentionJson.byCode["ORV-TEAM-001"]?.phone, "0550887799");

    // 11. Logout revokes that sid immediately (replay gets 401)
    const logoutRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: activeStaffCookie,
        body: { actor: "staff", action: "logout" },
      }),
    );
    assert.equal(logoutRes.status, 200);

    const replayAfterLogout = await staffOrdersGet(
      makeReq("http://localhost:3000/api/confirm-desk/orders", { cookie: activeStaffCookie }),
    );
    assert.equal(replayAfterLogout.status, 401, "Logged-out sid replay must return 401");

    // 12. 6th failed login attempt triggers 429 rate limit
    for (let i = 0; i < 5; i++) {
      const failAttempt = await teamPost(
        makeReq("http://localhost:3000/api/team/confirmation", {
          method: "POST",
          headers: { "x-forwarded-for": "198.51.100.44" },
          body: { actor: "staff", action: "login", username: "sara_conf", password: "WrongPassword" },
        }),
      );
      assert.equal(failAttempt.status, 401);
    }
    const rateLimitedAttempt = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.44" },
        body: { actor: "staff", action: "login", username: "sara_conf", password: "Password123" },
      }),
    );
    assert.equal(rateLimitedAttempt.status, 429, "6th attempt after 5 failures must return 429");

    // 12b. IP rotation targeting same username still triggers 429 via per-username bucket
    __testResetStaffAuthSecurityState();
    for (let i = 1; i <= 5; i++) {
      const rotFail = await teamPost(
        makeReq("http://localhost:3000/api/team/confirmation", {
          method: "POST",
          headers: { "x-real-ip": `203.0.113.${i}` },
          body: { actor: "staff", action: "login", username: "sara_conf", password: "WrongPassword" },
        }),
      );
      assert.equal(rotFail.status, 401);
    }
    const rotLimited = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        headers: { "x-real-ip": "203.0.113.99" },
        body: { actor: "staff", action: "login", username: "sara_conf", password: "Password123" },
      }),
    );
    assert.equal(rotLimited.status, 429, "Rotating IPs against same username must still trigger 429");

    // 13. Staff routes enforce strict CSRF Origin even in non-production when cookie is present
    const missingOriginStaffPost = await teamPost(
      new NextRequest("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          cookie: activeStaffCookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ actor: "staff", action: "message", body: "csrf" }),
      }),
    );
    assert.equal(
      missingOriginStaffPost.status,
      403,
      "Missing Origin on staff cookie POST must return 403 even in non-prod",
    );

    const missingOriginDeskPost = await staffOrdersPost(
      new NextRequest("http://localhost:3000/api/confirm-desk/orders", {
        method: "POST",
        headers: {
          host: "localhost:3000",
          cookie: activeStaffCookie,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "add_remark", orderId: "ORV-TEAM-001", text: "csrf" }),
      }),
    );
    assert.equal(
      missingOriginDeskPost.status,
      403,
      "Missing Origin on confirm-desk cookie POST must return 403 even in non-prod",
    );

    // 14. Remarks phone redaction before reveal vs visible after reveal
    saveAllFallbackOrders([
      {
        id: "ord-team-1",
        orderNumber: "ORV-TEAM-001",
        customerName: "سليم بن عيسى",
        customerPhone: "0550887799",
        customerPhone2: null,
        wilayaCode: 16,
        wilayaName: "الجزائر",
        communeName: "حيدرة",
        deliveryType: "DOMICILE",
        deliveryAddress: "شارع ديدوش مراد",
        packId: "PACK1",
        productName: "باقة المحترفين",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        status: "PENDING",
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
      },
      {
        id: "ord-team-remark",
        orderNumber: "ORV-TEAM-REM-002",
        customerName: "أمينة لعموري",
        customerPhone: "0770998877",
        customerPhone2: null,
        wilayaCode: 16,
        wilayaName: "الجزائر",
        communeName: "باب الزوار",
        deliveryType: "DOMICILE",
        deliveryAddress: "حي 5 جويلية",
        packId: "PACK1",
        productName: "باقة المحترفين",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        status: "PENDING",
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
        remarks: [
          {
            event: "ORDER_CONVERSION",
            compact_maj: "SWITCH -> Amina | Tel: 0770998877 | W16 Alger (DOM) | COD: 5450 DA",
            diff: {
              phone: { from: "0550887799", to: "0770998877" },
            },
          },
          {
            event: "STAFF_ORDER_REMARK",
            operator: "Staff:admin",
            note: "الزبون يطلب الاتصال على 0770998877 أو +213550887799",
            timestamp_utc: new Date().toISOString(),
          },
        ],
      },
      {
        id: "ord-team-deliv",
        orderNumber: "ORV-TEAM-DELIV-003",
        customerName: "كريم مسلم",
        customerPhone: "0661223344",
        customerPhone2: null,
        wilayaCode: 16,
        wilayaName: "الجزائر",
        communeName: "القبة",
        deliveryType: "DOMICILE",
        deliveryAddress: "شارع 1",
        packId: "PACK1",
        productName: "باقة المحترفين",
        productPrice: 4950,
        shippingFee: 500,
        totalPayable: 5450,
        status: "DELIVERED",
        originHub: "BISKRA_07",
        createdAt: new Date().toISOString(),
      },
    ]);

    const queueMaskedRes = await (
      await teamGet(makeReq("http://localhost:3000/api/team/confirmation?view=queue", { cookie: activeStaffCookie }))
    ).json();
    const remOrderMasked = queueMaskedRes.orders.find(
      (o: { orderNumber: string }) => o.orderNumber === "ORV-TEAM-REM-002",
    );
    assert.ok(remOrderMasked, "Expected ORV-TEAM-REM-002 in staff queue");
    assert.equal(remOrderMasked.phoneRevealed, false);
    const serializedMaskedRemarks = JSON.stringify(remOrderMasked.remarks);
    assert.equal(serializedMaskedRemarks.includes("0770998877"), false, "remarks must redact target phone");
    assert.equal(serializedMaskedRemarks.includes("0550887799"), false, "remarks must redact source/intl phone");

    await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: activeStaffCookie,
        body: { action: "reveal", orderId: "ORV-TEAM-REM-002" },
      }),
    );
    const queueUnmaskedRes = await (
      await teamGet(makeReq("http://localhost:3000/api/team/confirmation?view=queue", { cookie: activeStaffCookie }))
    ).json();
    const remOrderUnmasked = queueUnmaskedRes.orders.find(
      (o: { orderNumber: string }) => o.orderNumber === "ORV-TEAM-REM-002",
    );
    assert.equal(remOrderUnmasked.phoneRevealed, true);
    assert.ok(
      JSON.stringify(remOrderUnmasked.remarks).includes("0770998877"),
      "remarks should show real phone once phoneRevealed is true",
    );

    // 15. Terminal status (DELIVERED) blocks outcome & cancel & reveal
    const deliveredOutcomeRes = await staffOrdersPost(
      makeReq("http://localhost:3000/api/confirm-desk/orders", {
        method: "POST",
        cookie: activeStaffCookie,
        body: { action: "outcome", orderId: "ORV-TEAM-DELIV-003", outcome: "confirmed" },
      }),
    );
    assert.equal(deliveredOutcomeRes.status >= 400, true, "DELIVERED order outcome must be rejected");

    const deliveredCancelRes = await staffOrdersPost(
      makeReq("http://localhost:3000/api/confirm-desk/orders", {
        method: "POST",
        cookie: activeStaffCookie,
        body: { action: "cancel", orderId: "ORV-TEAM-DELIV-003", reason: "test" },
      }),
    );
    assert.equal(deliveredCancelRes.status >= 400, true, "DELIVERED order cancel must be rejected");

    // 16. Cross-staff KPI overwrite on finalized order is blocked with 409
    const createSecondRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        cookie: adminCookie,
        body: { action: "create", name: "كريم تأكيد", username: "karim_conf", password: "Password123" },
      }),
    );
    assert.equal(createSecondRes.status, 200);
    const secondLoginRes = await teamPost(
      makeReq("http://localhost:3000/api/team/confirmation", {
        method: "POST",
        body: { action: "login", username: "karim_conf", password: "Password123" },
      }),
    );
    const secondCookieMatch = (secondLoginRes.headers.get("set-cookie") || "").match(/orva_staff_session=([^;]+)/);
    const secondStaffCookie = `${STAFF_COOKIE}=${secondCookieMatch?.[1]}`;

    const staff1ConfirmRem = await staffOrdersPost(
      makeReq("http://localhost:3000/api/confirm-desk/orders", {
        method: "POST",
        cookie: activeStaffCookie,
        body: { action: "outcome", orderId: "ORV-TEAM-REM-002", outcome: "confirmed" },
      }),
    );
    assert.equal(staff1ConfirmRem.status, 200);

    const staff2OverwriteRes = await staffOrdersPost(
      makeReq("http://localhost:3000/api/confirm-desk/orders", {
        method: "POST",
        cookie: secondStaffCookie,
        body: { action: "outcome", orderId: "ord-team-remark", outcome: "rejected" },
      }),
    );
    assert.equal(staff2OverwriteRes.status, 409, "Cross-staff KPI overwrite on finalized order must return 409");

    // 17. Concurrent pushStaffOrderToCourier mutex prevents duplicate push (one succeeds, one 409)
    const prevEnvPush = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    try {
      const [pushA, pushB] = await Promise.allSettled([
        pushStaffOrderToCourier({
          memberId: createdMember.id,
          operatorLabel: "Staff:sara_conf",
          orderId: "ORV-TEAM-REM-002",
        }),
        pushStaffOrderToCourier({
          memberId: createdMember.id,
          operatorLabel: "Staff:sara_conf",
          orderId: "ORV-TEAM-REM-002",
        }),
      ]);
      const fulfilledCount = [pushA, pushB].filter((r) => r.status === "fulfilled").length;
      const rejectedStatuses = [pushA, pushB]
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => (r.reason as { status?: number })?.status);
      assert.equal(fulfilledCount, 1, "Exactly one concurrent push must succeed");
      assert.deepEqual(rejectedStatuses, [409], "Concurrent duplicate push must fail with 409");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnvPush;
    }

    // 18. loadOperationalRawOrders reads courier_status/courier_status_ar and syncStaffOrderTracking writes orders + deliveries
    const syncUpdates: Array<{ table: string; patch: Record<string, unknown> }> = [];
    __testSetDatabaseClient({
      from: (table: string) => ({
        select: () => ({
          order: () => ({
            limit: async () => ({
              data:
                table === "orders"
                  ? [
                      {
                        id: "db-sync-uuid-1",
                        order_id: "ORV-DB-SYNC-004",
                        order_number: "ORV-DB-SYNC-004",
                        customer_name: "نبيل التوصيل",
                        customer_phone: "0551998877",
                        wilaya_name: "الجزائر",
                        wilaya_code: 16,
                        commune_name: "الحراش",
                        delivery_type: "DOMICILE",
                        delivery_address: "شارع الحرية",
                        product_name: "باك 1",
                        subtotal: 4950,
                        delivery_fee: 500,
                        total: 5450,
                        status: "SHIPPED",
                        tracking_code: "DEV-RED-SYNC01",
                        courier_id: "redex",
                        courier_name: "Redex",
                        courier_status: "prete_a_expedier",
                        courier_status_ar: "جاهز للإرسال",
                        carrier_status: null,
                        carrier_status_ar: null,
                        remarks: [],
                        metadata: {},
                        created_at: new Date().toISOString(),
                      },
                    ]
                  : [],
              error: null,
            }),
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          syncUpdates.push({ table, patch });
          return {
            or: async () => ({ data: [], error: null }),
            eq: async () => ({ data: [], error: null }),
          };
        },
        upsert: async () => ({ data: null, error: null }),
      }),
    });

    const syncQueue = await (
      await teamGet(makeReq("http://localhost:3000/api/team/confirmation?view=queue", { cookie: activeStaffCookie }))
    ).json();
    const dbSyncItem = syncQueue.orders.find((o: { orderNumber: string }) => o.orderNumber === "ORV-DB-SYNC-004");
    assert.equal(dbSyncItem?.carrierStatus, "prete_a_expedier", "Must read courier_status column");
    assert.equal(dbSyncItem?.carrierStatusAr, "جاهز للإرسال", "Must read courier_status_ar column");

    const prevEnvSync = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    try {
      await syncStaffOrderTracking({ memberId: createdMember.id, orderId: "ORV-DB-SYNC-004" });
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnvSync;
    }
    assert.ok(
      syncUpdates.some(
        (u) => u.table === "orders" && "courier_status" in u.patch && "courier_last_synced_at" in u.patch,
      ),
      "syncStaffOrderTracking must persist courier_status & courier_last_synced_at to orders",
    );
    assert.ok(
      syncUpdates.some(
        (u) => u.table === "deliveries" && "carrier_status" in u.patch && "carrier_status_ar" in u.patch,
      ),
      "syncStaffOrderTracking must persist carrier_status & carrier_status_ar to deliveries",
    );

    console.log(
      "  [PASS] All Confirmation Team security, phone masking, isolation, revocation, dual-cookie & rate-limit checks passed.",
    );
  } finally {
    __testResetConfirmationTeamMemory();
    __testResetStaffAuthSecurityState();
    __testResetDatabaseInstance();
    if (fs.existsSync(tmpFallbackPath)) fs.unlinkSync(tmpFallbackPath);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
