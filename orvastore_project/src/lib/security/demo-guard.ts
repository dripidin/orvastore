import type { NextRequest } from "next/server";

import {
  type AdminSessionPayload,
  getVerifiedAdminSession,
  isLocalDevDemoAdminRequest,
  verifyAdminSessionOrLocalDevDemo,
} from "@/lib/auth/admin-auth";

/**
 * Enforces that the request carries either a cryptographically verified admin session
 * OR the strictly local-development demo session header (`x-orva-demo-session: 1`)
 * on `localhost` / `127.0.0.1` when `NODE_ENV === "development"`.
 *
 * Never accepts unauthenticated `?demo=1` query params or `body.demo` flags.
 */
export async function requireAdminOrLocalDevDemo(request: NextRequest): Promise<boolean> {
  return verifyAdminSessionOrLocalDevDemo(request);
}

export interface AdminOrLocalDevDemoContext {
  authorized: boolean;
  adminSession: AdminSessionPayload | null;
  demoMode: boolean;
}

/**
 * Resolves full authorization context for routes that need actor identity
 * and local-dev demo dataset scoping without ever trusting `?demo=1` or `body.demo`.
 */
export async function resolveAdminOrLocalDevDemoContext(request: NextRequest): Promise<AdminOrLocalDevDemoContext> {
  const adminSession = await getVerifiedAdminSession(request);
  if (adminSession?.sid && adminSession.role === "admin") {
    return {
      authorized: true,
      adminSession,
      demoMode: false,
    };
  }

  if (isLocalDevDemoAdminRequest(request)) {
    return {
      authorized: true,
      adminSession: null,
      demoMode: true,
    };
  }

  return {
    authorized: false,
    adminSession: null,
    demoMode: false,
  };
}
