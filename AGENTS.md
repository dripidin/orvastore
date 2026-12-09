# ORVA Store — Workspace Rules

## Project Identity: ORVA Store vs. EcoDrip SaaS

- **Two Separate Projects**: **ORVA Store** (`orvastore_project/`) is an independent **personal single-merchant flagship store** where full capabilities are enabled and tested without subscription tiers or feature gates; **EcoDrip** (`e:\Websites On Line\ECODRIP/` sibling workspace) is a **separate multi-merchant SaaS store-builder platform** currently under active local development and testing before public launch.
- **No SaaS Paywalls Inside ORVA**: Never lock features in `orvastore_project/` behind subscription plans, quotas, or SaaS billing/tier checks; ORVA receives the full, unrestricted feature set as the personal flagship store.
- **SaaS-Ready Modularity (`store_id`)**: When designing or extending core modules in `orvastore_project/` (settings, couriers, confirmation team, integrations, extensions), keep `store_id` scoping and clean service boundaries intact so proven features can later be ported cleanly into the multi-tenant EcoDrip SaaS platform.
- **Strict Release & Scope Separation**: Keep multi-tenant onboarding, merchant subscription plans, sub-stores, and SaaS platform controls scoped to the EcoDrip project unless explicitly asked to prototype a single-store feature first in ORVA.

## Production Hosting & Deployment (Hostinger)

- **Hosting Provider**: ORVA Store (`orvastore_project/`) is hosted on **Hostinger**, **not** Vercel.
- **Ignore Legacy Vercel Artifacts**: Disregard any leftover `.vercel/` directories, `VERCEL_*` environment variables, or globally installed Vercel deployment skills when advising on or executing deployments, domains, DNS, or production environment configuration for this workspace.
- **Deployment Flow**: Publish updates by committing and pushing verified changes to GitHub `origin/main` (`https://github.com/dripidin/orvastore.git`), from which Hostinger pulls and deploys.
- **Production Configuration & Tools**: Refer to Hostinger's environment variables panel and available Hostinger MCP tools (`hostinger-hosting`, `hostinger-dns`, `hostinger-domains`, `hostinger-vps`) rather than Vercel CLI or Vercel Dashboard.
- **Clean Git Pushes**: When pushing deployment updates to GitHub, stage only intended project files (`package.json`, `package-lock.json`, `src/`, `tests/`, etc.) and never commit local secrets or IDE/MCP artifacts (`.env*`, `.mcp.json`, `.cursor/`, `.vscode/`, `dashboard-template/`).
