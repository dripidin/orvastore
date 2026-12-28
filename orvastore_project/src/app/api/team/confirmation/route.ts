import { type NextRequest, NextResponse } from "next/server";

import { z } from "zod";

import { isLocalDevDemoAdminRequest, verifyAdminSession } from "@/lib/auth/admin-auth";
import {
  checkStaffLoginRateLimit,
  clearStaffLoginFailures,
  clearStaffSessionCookie,
  readStaffSession,
  recordStaffLoginFailure,
  revokeStaffSession,
  setStaffSessionCookie,
  signStaffSession,
  verifyStaffCsrfOrigin,
} from "@/lib/auth/staff-auth";
import { extractTrustedClientIp } from "@/lib/security/client-ip";
import {
  addTeamMessage,
  authenticateConfirmationMember,
  confirmationKpi,
  createConfirmationMember,
  getConfirmationPayoutRate,
  getOrderDiscountCap,
  hasRevealedPhone,
  listConfirmationMemberReports,
  listConfirmationMembers,
  listStaffOrderQueue,
  listTeamAudit,
  listTeamMessages,
  recordConfirmationOutcome,
  resetConfirmationMemberPassword,
  revealOrderPhone,
  setConfirmationMemberActive,
  setConfirmationPayoutRate,
  setOrderDiscountCap,
  TeamValidationError,
  updateConfirmationMemberSettings,
  verifyActiveStaffSession,
} from "@/lib/team/confirmation-team";

export const dynamic = "force-dynamic";

const outcomeSchema = z.enum(["confirmed", "rejected", "no_answer"]);
const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
  Pragma: "no-cache",
} as const;

function jsonNoStore(body: unknown, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...(extraHeaders ?? {}) },
  });
}

function getClientIp(request: NextRequest): string {
  return extractTrustedClientIp(request);
}

export async function GET(request: NextRequest) {
  const view = request.nextUrl.searchParams.get("view");
  const requestedActor = request.nextUrl.searchParams.get("actor");

  if (requestedActor === "staff" || view === "queue") {
    const staff = await verifyActiveStaffSession(request);
    if (!staff) {
      return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
    }
    if (view === "queue") {
      const [orders, messages] = await Promise.all([listStaffOrderQueue(staff.sub), listTeamMessages(staff.sub)]);
      return jsonNoStore({
        success: true,
        role: "confirmer",
        memberId: staff.sub,
        member: { id: staff.sub, name: staff.name, username: staff.username },
        orders,
        messages,
      });
    }
    const messages = await listTeamMessages(staff.sub);
    return jsonNoStore({
      success: true,
      role: "confirmer",
      memberId: staff.sub,
      member: { id: staff.sub, name: staff.name, username: staff.username },
      messages,
    });
  }

  const admin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
  if (requestedActor === "admin" && !admin) {
    return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
  }
  if (admin) {
    if (view === "discount_cap") {
      const orderId = request.nextUrl.searchParams.get("orderId") || "";
      const cap = await getOrderDiscountCap(orderId);
      return jsonNoStore({ success: true, maxPercent: cap });
    }
    if (view === "chat_inbox") {
      const [members, messages] = await Promise.all([listConfirmationMembers(), listTeamMessages()]);
      return jsonNoStore({
        success: true,
        role: "admin",
        members: members.map((member) => ({ id: member.id, name: member.name, username: member.username })),
        messages,
      });
    }
    const memberId = request.nextUrl.searchParams.get("memberId") || undefined;
    try {
      const [members, kpi, messages, audit, reports] = await Promise.all([
        listConfirmationMembers(),
        confirmationKpi(),
        listTeamMessages(),
        listTeamAudit(memberId),
        listConfirmationMemberReports(),
      ]);
      return jsonNoStore({
        success: true,
        role: "admin",
        members,
        kpi,
        messages,
        audit,
        reports,
        payoutRateDzd: getConfirmationPayoutRate(),
      });
    } catch (err) {
      if (process.env.NODE_ENV !== "development") {
        throw err;
      }
      const nowIso = new Date().toISOString();
      const devMembers = [
        {
          id: "MEM-101",
          name: "أمين بن صالح",
          username: "amine.dz",
          active: true,
          createdAt: "2026-10-01T08:00:00.000Z",
          payoutRateDzd: 100,
          maxDiscountPercent: 10,
        },
        {
          id: "MEM-102",
          name: "سارة قاسمي",
          username: "sara.dz",
          active: true,
          createdAt: "2026-10-05T08:00:00.000Z",
          payoutRateDzd: 100,
          maxDiscountPercent: 10,
        },
        {
          id: "MEM-103",
          name: "وليد بوزيد",
          username: "walid.dz",
          active: true,
          createdAt: "2026-10-12T08:00:00.000Z",
          payoutRateDzd: 90,
          maxDiscountPercent: 5,
        },
        {
          id: "MEM-104",
          name: "نورة منصوري",
          username: "noura.dz",
          active: false,
          createdAt: "2026-11-01T08:00:00.000Z",
          payoutRateDzd: 90,
          maxDiscountPercent: 5,
        },
      ];
      const devKpi = devMembers.map((m, i) => {
        const confirmed = [18, 14, 10, 0][i] ?? 0;
        const rejected = [2, 3, 4, 0][i] ?? 0;
        const noAnswer = [4, 5, 6, 0][i] ?? 0;
        const decided = confirmed + rejected + noAnswer;
        const revealed = decided + (m.active ? 2 : 0);
        return {
          memberId: m.id,
          name: m.name,
          active: m.active,
          revealed,
          confirmed,
          rejected,
          noAnswer,
          confirmationRate: decided > 0 ? Math.round((confirmed / decided) * 100) : 0,
        };
      });
      return jsonNoStore({
        success: true,
        role: "admin",
        members: devMembers,
        kpi: devKpi,
        messages: [
          {
            id: "msg-dev-1",
            memberId: "MEM-101",
            from: "member",
            body: "تم تأكيد طلبية ORVA-10962 وجاهزة للشحن إلى إيليزي.",
            createdAt: nowIso,
          },
          {
            id: "msg-dev-2",
            memberId: "MEM-102",
            from: "admin",
            body: "ممتاز، ركّزوا اليوم على طلبيات الشمال أولاً.",
            createdAt: new Date(Date.now() - 1800 * 1000).toISOString(),
          },
        ],
        audit: [],
        reports: devMembers.map((m, i) => {
          const k = devKpi[i];
          const deliveredCount = m.active ? Math.max(0, k.confirmed - 3 - i) : 0;
          const openCount = m.active ? Math.max(0, k.confirmed - deliveredCount) : 0;
          const rateDzd = m.payoutRateDzd ?? 100;
          return {
            memberId: m.id,
            name: m.name,
            username: m.username,
            active: m.active,
            revealed: k.revealed,
            confirmed: k.confirmed,
            rejected: k.rejected,
            noAnswer: k.noAnswer,
            confirmationRate: k.confirmationRate,
            deliveredCount,
            openCount,
            payoutDzd: deliveredCount * rateDzd,
            payoutRateDzd: rateDzd,
            maxDiscountPercent: m.maxDiscountPercent ?? 5,
          };
        }),
        payoutRateDzd: 100,
      });
    }
  }

  const staff = await verifyActiveStaffSession(request);
  if (!staff) {
    return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
  }
  const messages = await listTeamMessages(staff.sub);
  return jsonNoStore({
    success: true,
    role: "confirmer",
    memberId: staff.sub,
    member: { id: staff.sub, name: staff.name, username: staff.username },
    messages,
  });
}

export async function POST(request: NextRequest) {
  if (!verifyStaffCsrfOrigin(request)) {
    return jsonNoStore({ success: false, error: "Invalid request origin" }, 403);
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "");
  const requestedActor =
    request.nextUrl.searchParams.get("actor") || (typeof body.actor === "string" ? body.actor : null);

  try {
    if (action === "login") {
      const cleanUsername = String(body.username || "")
        .trim()
        .toLowerCase();
      const ipKey = `ip:${getClientIp(request)}`;
      const rateKeys = cleanUsername ? [ipKey, `user:${cleanUsername}`] : [ipKey];

      let retryAfterSec = 0;
      for (const key of rateKeys) {
        const rate = checkStaffLoginRateLimit(key);
        if (!rate.allowed) {
          retryAfterSec = Math.max(retryAfterSec, rate.retryAfterSec);
        }
      }
      if (retryAfterSec > 0) {
        return jsonNoStore(
          {
            success: false,
            error: `تم تجاوز عدد محاولات الدخول. يرجى المحاولة بعد ${retryAfterSec} ثانية.`,
          },
          429,
          { "Retry-After": String(retryAfterSec) },
        );
      }

      const member = await authenticateConfirmationMember(cleanUsername, String(body.password || ""));
      if (!member) {
        for (const key of rateKeys) {
          recordStaffLoginFailure(key);
        }
        return jsonNoStore({ success: false, error: "بيانات الدخول غير صحيحة أو الحساب متوقف." }, 401);
      }
      for (const key of rateKeys) {
        clearStaffLoginFailures(key);
      }
      const minIatMs = member.tokensValidAfter != null ? member.tokensValidAfter + 1 : undefined;
      const publicMember = { id: member.id, name: member.name, username: member.username };
      const response = jsonNoStore({ success: true, member: publicMember });
      setStaffSessionCookie(response, signStaffSession(member.id, minIatMs));
      return response;
    }

    if (action === "logout") {
      const currentStaff = readStaffSession(request);
      if (currentStaff?.sid) {
        await revokeStaffSession(currentStaff.sid, currentStaff.exp);
      }
      const response = jsonNoStore({ success: true });
      clearStaffSessionCookie(response);
      return response;
    }

    const admin = (await verifyAdminSession(request)) || isLocalDevDemoAdminRequest(request);
    const staff = await verifyActiveStaffSession(request);

    if (action === "set_payout_rate") {
      if (!admin) {
        return jsonNoStore({ success: false, error: "انتهت جلسة الإدارة — يرجى تسجيل الدخول بحساب الأدمن أولاً." }, 403);
      }
      const rate = setConfirmationPayoutRate(Number(body.rateDzd));
      return jsonNoStore({ success: true, payoutRateDzd: rate });
    }

    if (
      action === "create" ||
      action === "active" ||
      action === "update_member_settings" ||
      action === "set_order_discount_cap" ||
      action === "reset_password"
    ) {
      if (!admin) {
        return jsonNoStore({ success: false, error: "انتهت جلسة الإدارة — يرجى تسجيل الدخول بحساب الأدمن أولاً." }, 403);
      }
      if (action === "create") {
        const member = await createConfirmationMember({
          name: String(body.name || ""),
          username: String(body.username || ""),
          password: String(body.password || ""),
        });
        const payoutRateDzd =
          body.payoutRateDzd == null || body.payoutRateDzd === "" ? undefined : Number(body.payoutRateDzd);
        const maxDiscountPercent =
          body.maxDiscountPercent == null || body.maxDiscountPercent === ""
            ? undefined
            : Number(body.maxDiscountPercent);
        if (payoutRateDzd != null || maxDiscountPercent != null) {
          const updated = await updateConfirmationMemberSettings(member.id, {
            payoutRateDzd,
            maxDiscountPercent,
          });
          return jsonNoStore({ success: true, member: updated });
        }
        return jsonNoStore({ success: true, member });
      }
      if (action === "update_member_settings") {
        const patch: { payoutRateDzd?: number | null; maxDiscountPercent?: number } = {};
        if ("payoutRateDzd" in body) {
          patch.payoutRateDzd =
            body.payoutRateDzd === "" || body.payoutRateDzd == null ? null : Number(body.payoutRateDzd);
        }
        if (body.maxDiscountPercent != null && body.maxDiscountPercent !== "") {
          patch.maxDiscountPercent = Number(body.maxDiscountPercent);
        }
        const updated = await updateConfirmationMemberSettings(String(body.id || body.memberId || ""), patch);
        return jsonNoStore({ success: true, member: updated });
      }
      if (action === "set_order_discount_cap") {
        const cap = await setOrderDiscountCap(
          String(body.orderId || ""),
          Number(body.maxPercent ?? body.maxDiscountPercent),
        );
        return jsonNoStore({ success: true, ...cap });
      }
      if (action === "reset_password") {
        const result = await resetConfirmationMemberPassword(String(body.id || ""));
        return jsonNoStore({ success: true, ...result });
      }
      const updated = await setConfirmationMemberActive(String(body.id || ""), Boolean(body.active));
      return jsonNoStore({ success: true, member: updated });
    }

    let resolvedRole: "admin" | "staff" | null = null;
    if (requestedActor === "staff") {
      if (!staff) return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
      resolvedRole = "staff";
    } else if (requestedActor === "admin") {
      if (!admin) return jsonNoStore({ success: false, error: "Forbidden" }, 403);
      resolvedRole = "admin";
    } else if (staff && !admin) {
      resolvedRole = "staff";
    } else if (admin && !staff) {
      resolvedRole = "admin";
    } else if (admin && staff) {
      resolvedRole = String(body.memberId || "").trim() ? "admin" : "staff";
    }

    if (!resolvedRole) {
      return jsonNoStore({ success: false, error: "Unauthorized" }, 401);
    }

    const memberId = resolvedRole === "admin" ? String(body.memberId || "") : (staff?.sub ?? "");

    if (action === "reveal") {
      if (!memberId) return jsonNoStore({ success: false, error: "العضو مطلوب." }, 400);
      const orderId = String(body.orderId || "").trim();
      if (!orderId) return jsonNoStore({ success: false, error: "معرّف الطلبية مطلوب." }, 400);
      const { reveal, phone } = await revealOrderPhone(memberId, orderId);
      return jsonNoStore({ success: true, reveal, phone, visible: true });
    }

    if (action === "phone-visible") {
      const orderId = String(body.orderId || "").trim();
      const visible = resolvedRole === "admin" || (await hasRevealedPhone(memberId, orderId));
      return jsonNoStore({ success: true, visible });
    }

    if (action === "outcome") {
      if (!memberId) return jsonNoStore({ success: false, error: "العضو مطلوب." }, 400);
      const parsedOutcome = outcomeSchema.safeParse(body.outcome);
      if (!parsedOutcome.success) {
        return jsonNoStore({ success: false, error: "نتيجة التأكيد غير صالحة." }, 400);
      }
      await recordConfirmationOutcome({
        orderId: String(body.orderId || ""),
        memberId,
        outcome: parsedOutcome.data,
        at: new Date().toISOString(),
      });
      return jsonNoStore({ success: true });
    }

    if (action === "message") {
      const message = await addTeamMessage({
        memberId,
        from: resolvedRole === "admin" ? "admin" : "member",
        body: String(body.body || ""),
      });
      return jsonNoStore({ success: true, message });
    }

    return jsonNoStore({ success: false, error: "Unknown action" }, 400);
  } catch (err) {
    if (err instanceof TeamValidationError) {
      return jsonNoStore({ success: false, error: err.message }, err.status);
    }
    return jsonNoStore({ success: false, error: err instanceof Error ? err.message : "خطأ غير متوقع في الخادم." }, 500);
  }
}
