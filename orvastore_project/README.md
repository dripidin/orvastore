# ORVA Store (`orva-store.com`)

Arabic RTL Algerian Cash-on-Delivery (COD) e-commerce storefront, admin dashboard, and confirmation-team workspace built with **Next.js 15.5 (`App Router`, standalone build)**, React 19, TypeScript, Tailwind CSS v4, and shadcn/ui (`base-nova` / Base UI).

> **Deployment Stamp:** Hosted on **Hostinger Node.js (standalone) + MySQL / Dual DB** — **NOT Vercel**.
> See the single source of truth in [CONSTRAINTS.md](./CONSTRAINTS.md#deployment-stamp-single-source-of-truth).

## Surfaces

| Path | Purpose |
|------|---------|
| `/` · `/shop/` · `/pack1/` · `/pack2/` · `/pack3/` · `/p/[slug]/` | Customer storefront (69 wilayas, Stop-Desk in all 69, North 24–48h / South 48–72h) |
| `/dashboard/` | Admin dashboard (orders, profitability, media, page designer, gateways, settings) |
| `/confirm-desk/` | Confirmation-team workspace (isolated call queue, order outcomes, tracking, chat) |

## Documentation Map

- **[CONSTRAINTS.md](./CONSTRAINTS.md)** — Production floors, quality gates, and canonical **Hostinger** deployment stamp.
- **[DESIGN.md](./DESIGN.md)** — Dashboard semantic theme tokens, `data-unsaved` glow, gallery framing, and motion rules.
- **[AGENTS.md](./AGENTS.md)** — Coding conventions, directory layout, and repository rules for AI agents.

## Local Development

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:3000`.

## Checks & Production Build

```bash
npm run build   # Next.js 15 standalone build for Hostinger
npm run lint    # Biome lint
npm run check   # Biome lint + format check
npx tsc --noEmit
```

---

*Built on the [shadcn/ui](https://ui.shadcn.com/) Base UI admin dashboard foundation (`next-shadcn-admin-dashboard-baseui`).*
