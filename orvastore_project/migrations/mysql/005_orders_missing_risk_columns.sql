-- ============================================================================
-- Migration 005: Add missing optional risk & TikTok telemetry columns on orders
-- Compatible with MariaDB 10.5+ / 11.8+ (Additive & Idempotent)
-- ============================================================================

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS wilaya_delivery_rate DECIMAL(6,2) NULL,
    ADD COLUMN IF NOT EXISTS ttclid TEXT NULL,
    ADD COLUMN IF NOT EXISTS ttp TEXT NULL;
