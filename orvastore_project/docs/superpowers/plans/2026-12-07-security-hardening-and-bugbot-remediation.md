# Security Hardening & Bugbot Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `sp-subagent-driven-development` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate all Critical/High/Medium security vulnerabilities, secret exposures, SSRF/XSS/SQL injection vectors, auth/session/CSRF weaknesses, and Bugbot concurrency/MySQL bugs across `orvastore_project` and repo root without breaking existing checkout, delivery, storefront, admin dashboard, or confirmation desk workflows.

**Architecture:** Move all server-only secret getters out of `"use server"` modules into `import "server-only"` helpers; lock down `sanitizeSettingsForClient` + encrypt stored secrets with AES-256-GCM; replace interpolated `.or()` strings with strictly parameterized `.orEquals()`; enforce `https:`-only SSRF IP validation on courier `baseUrl` and prevent token exfiltration; migrate admin dashboard API auth purely to `HttpOnly` cookies with durable rate limits and staff `tokens_valid_after` revocation; fix MySQL `reroute.ts` (`tracking_number` bug + silent errors), `pushStaffOrderToCourier` concurrency/deliveries sync, `confirm-desk` field contracts, and `checkout.ts` idempotency/collision bugs; sanitize JSON-LD/pixel scripts, HTML generator URLs, and CSV exports.

**Tech Stack:** Next.js 15 App Router, TypeScript, MySQL (`mysql2`), Zod, Node `crypto` (HMAC-SHA256 & AES-256-GCM), `npx tsx`, Biome, Hostinger production hosting.

**Spec:** User-requested `/review-security`, `/review-bugbot`, and `/sp-writing-plans` findings verified against `e:\Websites On Line\Orvastore\orvastore_project` on 2026-12-07.

## Global Constraints
- Production hosting is **Hostinger** (NOT Vercel); follow `e:\Websites On Line\Orvastore\AGENTS.md`.
- Fail-Closed (`NODE_ENV === "production"`) for every cryptographic signing/encryption secret, auth check, and empty/malformed SQL `.or()` predicate.
- NEVER return raw secrets (`telegram.botToken`, `geminiAi.apiKey`, `vercelAnalytics.token`, `couriers.*.apiToken/apiKey/apiSecret`, `media.bridgeSecret`, `metaPixel.capiToken`, `tiktokPixel.eventsApiToken`) in any browser/client API or Server Action response; secret inputs in UI are write-only with masked status metadata (`has*`, `*Last4`).
- Keep `src/data/fallback-orders.json` cleanly `[]`, NEVER commit or push to GitHub, NEVER discard existing working tree changes, and NEVER log raw live secrets.
- Every task follows strict TDD (failing test first -> minimal clean fix -> test pass + `npx biome check` + `npx tsc --noEmit`) and passes independent review (`SPEC` + `QUALITY`).

## Review Focus
1. Calling any Server Action in `settings.ts` or `ai-agent.ts` with a `next-action` header and no admin session cookie must be rejected or impossible (server-only getters are not Server Actions).
2. Passing `orderId = "ORV-1,id.not.is.null"` or `","` into `reconciliation/actions`, `delivery`, or `reroute` must never broaden SQL `WHERE` clauses or evaluate to `1=1`.
3. Passing `baseUrl = "http://169.254.169.254/latest/meta-data/#"` or `https://127.0.0.1/` or changing `baseUrl` while omitting credentials must be rejected and never leak stored tokens.
4. Concurrent `push_courier` clicks by staff must never push two parcels at the courier, and must persist `in_redex: true` + a `deliveries` row in MySQL.
5. Reactivating a suspended confirmer must never revive stolen pre-deactivation `orva_staff_session` cookies (`tokens_valid_after`), and `remarks` must redact phones before reveal.

---

### Task 1: Close Unauthenticated Server Actions & Secret Exposure
**Files:**
- Create: `src/lib/settings/server.ts` (`import "server-only"`)
- Modify: `src/app/actions/settings.ts`, `src/app/actions/ai-agent.ts`, `src/lib/settings/settings-store.ts`, `src/lib/auth/admin-auth.ts`, `src/app/api/admin-settings/route.ts`, `src/app/layout.tsx`, server callers of settings actions, and client callers (`admin-settings-dashboard.tsx`, `settings-integrations.tsx`, `ai-chat-card.tsx`, `ai-marketing-advisor-dialog.tsx`)
- Test: `tests/security/server-actions-and-secrets.test.ts`

- [ ] Write failing security test proving unauthenticated `next-action` Server Action calls leak/succeed and `sanitizeSettingsForClient` leaves secrets intact.
- [ ] Verify failure via `npx tsx tests/security/server-actions-and-secrets.test.ts`.
- [ ] Move server-only getters/mutators to `src/lib/settings/server.ts`; enforce `await assertAdminOnDirectServerAction()` unconditionally on all remaining `"use server"` exports in `settings.ts` & `ai-agent.ts` (narrow catch in `admin-auth.ts`); strip all secrets in `sanitizeSettingsForClient` and encrypt stored secrets via `encryptSecret()`; update `GET`/`POST /api/admin-settings` and UI callers to write-only secret handling without unauthenticated fallback actions.
- [ ] Re-run `tests/security/server-actions-and-secrets.test.ts`, Biome, and `tsc --noEmit`.

### Task 2: Lock Down `GET /api/delivery` & Eliminate MySQL `.or()` Filter Injection
**Files:**
- Modify: `src/lib/db/mysql.ts`, `src/app/api/delivery/route.ts`, `src/app/api/reconciliation/actions/route.ts`, `src/app/actions/reroute.ts`, `src/lib/team/confirmation-team.ts`, `src/lib/reconciliation/reconciliation-engine.ts`
- Test: `tests/security/mysql-or-injection-and-delivery-auth.test.ts`

- [ ] Write failing test covering `parseOrExpression("")`, comma `.or()` injection via `reconciliation/actions` & `orEquals`, unauthenticated `GET /api/delivery?action=track|get_tracking|get_products|test_connection|get_fees`, and `label_pdf` `Cache-Control` / `Content-Disposition`.
- [ ] Verify test fails.
- [ ] Fail closed in `parseOrExpression`, add `.orEquals(...)` & `sanitizeOrIdentifier`, replace all interpolated `.or(...)` calls, enforce `verifyAdminSession` upfront on `GET /api/delivery`, disable `courier=mock` in production, set `Cache-Control: private, no-store, max-age=0`, and sanitize `label_pdf` filename.
- [ ] Re-run test, `admin-auth-negative.test.ts`, Biome, and `tsc --noEmit`.

### Task 3: Prevent SSRF & Courier Token Exfiltration + Secure File Uploads & Path Traversal
**Files:**
- Create: `src/lib/security/url-guard.ts`
- Modify: `src/app/api/couriers/route.ts`, `src/app/api/couriers/[courierId]/route.ts`, `src/lib/couriers/credentials-store.ts`, `src/lib/couriers/ecotrack-client.ts`, `src/app/actions/settings.ts`, `src/lib/repository/mock-store-pages-repository.ts`, `src/app/api/ai-agent/files/route.ts`, `src/app/api/media/route.ts`, `src/app/api/store-products/upload/route.ts`, `src/app/api/reconciliation/route.ts`
- Test: `tests/security/ssrf-and-upload-guards.test.ts`

- [ ] Write failing test checking `assertSafeExternalHttpsUrl` against `http://`, fragments, private/link-local/loopback IPv4/IPv6, path traversal in `MockStorePagesRepository`, and oversized `.json` upload in `ai-agent/files`.
- [ ] Verify test fails.
- [ ] Implement `url-guard.ts`, enforce on courier save & `EcoTrackClient` fetch (`redirect: "error"`), block stored token reuse when `body.baseUrl` changes origin in `POST /api/couriers/[courierId]`, constrain `slug` + `path.resolve` in `MockStorePagesRepository`, and enforce file count & pre-read size limits.
- [ ] Re-run test, Biome, and `tsc --noEmit`.

### Task 4: Harden Auth, Sessions, Revocation, Rate Limiting & CSRF
**Files:**
- Modify: `src/lib/auth/admin-auth.ts`, `src/lib/auth/staff-auth.ts`, `src/lib/couriers/credentials-store.ts`, `src/app/api/auth/route.ts`, `src/app/api/delivery/route.ts`, `src/lib/orva-api.ts`, `src/app/(main)/dashboard/_components/admin-session-gate.tsx` (and client `orva_admin_token` readers), `src/app/api/team/confirmation/route.ts`, `src/lib/team/confirmation-team.ts`, `src/app/api/product-requests/route.ts`, `src/app/api/cron/reconcile-couriers/route.ts`, `src/app/api/couriers/webhook/route.ts`, `src/app/api/integrations/tiktok/{accounts,forms,webhook}/route.ts`, `src/lib/risk/spams-service.ts`, and UI callers of `sync_all_active` / TikTok `?refresh=1`
- Test: `tests/security/admin-auth-negative.test.ts`, `tests/team/confirmation-team-security.test.ts`

- [ ] Expand security tests for unsigned `invalidateSession`, admin login 429 lockout, `token` omitted from login JSON, durable `tokens_valid_after` across staff reactivation, `?secret=` rejection, and `GET` mutation rejection.
- [ ] Verify new assertions fail.
- [ ] Implement fixes cleanly while preserving programmatic `Bearer`/`x-admin-token` auth tests and `HttpOnly` browser session flow.
- [ ] Re-run tests, Biome, and `tsc --noEmit`.

### Task 5: Staff Scope Hardening & Bugbot Fixes (`reroute.ts`, `confirmation-team.ts`, `confirm-desk`, `checkout.ts`)
**Files:**
- Modify: `src/app/actions/reroute.ts`, `src/app/api/confirm-desk/orders/route.ts`, `src/lib/team/confirmation-team.ts`, `src/app/confirm-desk/page.tsx`, `src/app/(main)/dashboard/confirm/_components/confirmation-team-panel.tsx`, `src/app/actions/checkout.ts`
- Test: `tests/delivery/order-conversion-mysql.test.ts`, `tests/team/confirmation-team-security.test.ts`, `tests/checkout/checkout-persistence.test.ts`

- [ ] Expand tests for staff `reroute` price tampering block, `tracking_number` removal from `orders.update`, remarks phone redaction pre-reveal, terminal status mutation guard, KPI 409 conflict guard, `pushStaffOrderToCourier` concurrency lock + `deliveries` row, `syncStaffOrderTracking` MySQL persistence, and `checkout` spam replay `q=1`.
- [ ] Verify new assertions fail.
- [ ] Implement fixes across `reroute.ts`, `confirmation-team.ts`, `confirm-desk/page.tsx`, `confirmation-team-panel.tsx`, and `checkout.ts`.
- [ ] Re-run tests, Biome, and `tsc --noEmit`.

### Task 6: XSS, CSV Injection, `.gitignore`, Safe Production Errors & Config Hygiene
**Files:**
- Create: `src/lib/security/html-csv-sanitize.ts`
- Modify: `src/app/(storefront)/page.tsx`, `src/components/storefront/catalog/product-landing.tsx`, `src/components/storefront/analytics/{tiktok-pixel-head-script.tsx,meta-pixel.tsx}`, `src/app/actions/settings.ts`, `src/lib/generator/product-page-html-generator.ts`, `src/lib/settings/settings-store.ts`, `src/app/(main)/dashboard/ecommerce/_components/recent-orders.tsx`, `src/app/(main)/dashboard/categories/_components/categories-workspace.tsx`, `../.gitignore`, `src/lib/db/mysql.ts`, `src/app/api/{delivery-coverage,delivery-offices,mailbox,delivery,couriers,admin-settings}/route.ts`, `src/app/api/couriers/[courierId]/config/route.ts`, `src/app/actions/checkout.ts`, `.env.example`, `.env.production.example`
- Test: `tests/security/xss-and-csv-sanitization.test.ts`

- [ ] Write failing test verifying `safeJsonForScript`, HTML generator URL escaping & SVG rejection, `normalizeStoreLogoUrl` scheme checks, `sanitizeCsvCell`, and root `.gitignore` for `.mcp.json`.
- [ ] Verify failure.
- [ ] Implement sanitization helpers, apply across storefront/pixels/HTML generator/logo/CSV exports, update root `.gitignore`, scrub `.env*.example`, restore MySQL SSL verification default, and sanitize production error messages.
- [ ] Re-run all tests, Biome, `tsc --noEmit`, `npm run build`, and live E2E verification.
