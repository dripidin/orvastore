-- Additive, idempotent migration to add missing optional risk & TikTok telemetry columns
-- on public.orders so checkout inserts no longer trigger schema-mismatch column fallbacks.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS wilaya_delivery_rate numeric;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ttclid text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS ttp text;
