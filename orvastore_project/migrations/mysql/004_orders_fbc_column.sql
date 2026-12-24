-- ============================================================================
-- Migration 004: Add dedicated orders.fbc column for Meta Click ID persistence
-- Compatible with MariaDB 10.5+ / 11.8+ (Additive & Idempotent)
-- ============================================================================

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS fbc TEXT NULL;
