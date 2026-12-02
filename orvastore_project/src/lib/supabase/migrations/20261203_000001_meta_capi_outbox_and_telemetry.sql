-- ============================================================================
-- ORVA Store — Meta CAPI Durable Outbox & Order Telemetry
-- Migration: 20261203_000001_meta_capi_outbox_and_telemetry.sql
--
-- Scope:
--   1. Adds fbp, client_user_agent, and event_source_url telemetry columns
--      to public.orders.
--   2. Adds meta_capi_token_encrypted, meta_capi_api_version ('v25.0'), and
--      meta_usd_to_dzd_rate (245) to public.site_settings.
--   3. Creates public.meta_conversion_events durable outbox table with
--      UNIQUE (event_name, event_id) deduplication, lease locking columns,
--      partial outbox/lease indexes, and strict service_role-only RLS.
--
-- Safety Guarantees:
--   - Idempotent, transactional, PGlite-compatible, bounded timeouts.
--   - Zero PUBLIC, anon, or authenticated access to hashed PII or CAPI outbox.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- 1. Expand public.orders with Meta CAPI matching & URL telemetry columns
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS fbp TEXT,
    ADD COLUMN IF NOT EXISTS client_user_agent TEXT,
    ADD COLUMN IF NOT EXISTS event_source_url TEXT;

-- 2. Expand public.site_settings with encrypted CAPI token, API version & DZD/USD rate
ALTER TABLE public.site_settings
    ADD COLUMN IF NOT EXISTS meta_capi_token_encrypted TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS meta_capi_api_version TEXT DEFAULT 'v25.0',
    ADD COLUMN IF NOT EXISTS meta_usd_to_dzd_rate NUMERIC DEFAULT 245;

-- 3. Durable Meta CAPI Outbox & Deduplication Ledger
CREATE TABLE IF NOT EXISTS public.meta_conversion_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_name TEXT NOT NULL,
    event_id TEXT NOT NULL,
    order_id TEXT REFERENCES public.orders(order_id) ON DELETE SET NULL,
    pixel_id TEXT NOT NULL,
    action_source TEXT NOT NULL DEFAULT 'website',
    event_time BIGINT NOT NULL,
    event_source_url TEXT,
    user_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    custom_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    test_event_code TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
        status IN ('PENDING', 'PROCESSING', 'SENT', 'RETRY_SCHEDULED', 'PERMANENT_FAILED', 'SKIPPED')
    ),
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 8,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lease_token TEXT,
    lease_expires_at TIMESTAMPTZ,
    http_status INTEGER,
    meta_events_received INTEGER,
    meta_fbtrace_id TEXT,
    error_message TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_meta_conversion_events_dedup UNIQUE (event_name, event_id)
);

-- 4. Partial Outbox & Lookup Indexes
CREATE INDEX IF NOT EXISTS idx_meta_conversion_events_next_attempt
    ON public.meta_conversion_events (next_attempt_at)
    WHERE status IN ('PENDING', 'RETRY_SCHEDULED');

CREATE INDEX IF NOT EXISTS idx_meta_conversion_events_lease_expires
    ON public.meta_conversion_events (lease_expires_at)
    WHERE status = 'PROCESSING';

CREATE INDEX IF NOT EXISTS idx_meta_conversion_events_order_id
    ON public.meta_conversion_events (order_id);

-- 5. Strict RLS & Privilege Hardening (service_role ONLY)
ALTER TABLE public.meta_conversion_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meta_conversion_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on meta_conversion_events" ON public.meta_conversion_events;
CREATE POLICY "Service role full access on meta_conversion_events"
    ON public.meta_conversion_events FOR ALL TO service_role USING (true) WITH CHECK (true);

REVOKE ALL PRIVILEGES ON TABLE public.meta_conversion_events FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.meta_conversion_events TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
