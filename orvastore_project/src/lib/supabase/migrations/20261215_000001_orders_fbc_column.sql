-- ============================================================================
-- ORVA Store — Add dedicated orders.fbc column for Meta Click ID attribution
-- Migration: 20261215_000001_orders_fbc_column.sql
--
-- Scope:
--   Adds nullable `fbc` column to `public.orders` for durable storage of raw
--   Meta `_fbc` cookie values (`fb.<0-2>.<13-digit-ms>.<fbclid>`) without hashing
--   or truncation. Safe, additive, idempotent, zero impact on existing orders.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS fbc TEXT;

NOTIFY pgrst, 'reload schema';

COMMIT;
