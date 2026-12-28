# CONSTRAINTS.md

Last reviewed: 2026-12-28 by ORVA Store Engineering

This file is the written quality contract for **ORVA Store** (`orva-store.com`).
Do not weaken thresholds, silence checkers, or skip tests to make a change pass.

## Deployment Stamp (Single Source of Truth)

- **Hosting & Runtime:** **Hostinger Node.js (standalone `output: "standalone"`) + MySQL / Dual DB** (media served from `media.orva-store.com` via Hostinger FS / Bridge).
- **NOT Vercel:** Do **NOT** recommend Vercel deployments, Vercel CLI, Vercel dashboard checks, or Vercel Cron/Edge assumptions for ORVA Store.

## Floor (always enforced)

- No new suppression comments (`@ts-ignore`, `eslint-disable`) without an entry in Exceptions.
- No unimplemented stubs (`throw new Error("Not implemented")`, silent empty `catch {}` hiding failures).
- No skipped or deleted tests without a stated reason in the commit message.
- No secrets, tokens, API keys, passwords, or customer PII in source control or logs.
- Never mutate, lowercase, splice, or truncate real `fbclid` / `_fbc` values (`capi-param-builder-nodejs` + `validateMetaFbcPayload`).
- Keep `DEFAULT_COD_FORM_CONFIG.showCustomerEmail === false` by default (owner controls it from the landing editor; post-purchase email opt-in lives on `/checkout/confirmation`).
- Keep ORVA Store identity (`ORVA Store`, `orva-store.com`, Hostinger MySQL + `site_settings`) strictly isolated from sibling stores.
- Use `<Button nativeButton={false} render={<Link href="..." />} />` with `@base-ui/react` (never `asChild`).
- Do not weaken `CONSTRAINTS.md` to make a change pass.

## Enforced with numbers

| Dimension | Rule | Why this number | Checked by | Runs at |
|-----------|------|-----------------|------------|---------|
| Lint | Zero Biome errors on changed files | Keeps formatting & safety rules consistent | `npx biome check <changed files>` | pre-commit (Husky) |
| Build | Exit code 0 | Confirms Next.js 15 routes, ISR & bundles compile | `npm run build` | task end, release |
| Secrets | Zero value-pattern matches on staged diff | Blocks accidental credential leaks | Value-pattern scan (`JWT`, `EAA`, `AIza`, Telegram token, MySQL creds) | pre-commit / release |
| Meta & Risk Regressions | 100% pass across core suites | Protects `fbc` integrity, funnel dedup, EMQ, anti-spam & receipt opt-in | `npx tsx tests/integrations/*.test.ts` + `tests/risk/*.test.ts` + `tests/analytics/*.test.ts` | task end, release |
| Storefront Caching | Storefront layout/product pages export `revalidate = 60` | Enables fast edge/SSR caching while preserving instant admin invalidation | `tests/performance/landing-speed-and-submit-lock.test.ts` | task end, release |
| Double-Submit Protection | Synchronous `submittingLockRef` + `isRedirecting` lock in COD form | Stops rapid double-taps from creating duplicate orders before navigation | `tests/performance/landing-speed-and-submit-lock.test.ts` | task end |
