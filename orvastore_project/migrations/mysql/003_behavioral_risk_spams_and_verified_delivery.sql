-- ============================================================================
-- Migration 003: Behavioral Fake-Order Risk, Spams Quarantine & Verified Delivery Ad Signals
-- Compatible with MariaDB 10.5+ / 11.8+ (Idempotent)
-- ============================================================================

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS is_spam TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS wilaya_warning TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS wilaya_delivery_rate TINYINT UNSIGNED NULL,
    ADD COLUMN IF NOT EXISTS behavioral_signals JSON NULL,
    ADD COLUMN IF NOT EXISTS ai_risk_verdict VARCHAR(512) NULL,
    ADD COLUMN IF NOT EXISTS delivery_verified_at DATETIME(3) NULL,
    ADD COLUMN IF NOT EXISTS ttclid TEXT NULL,
    ADD COLUMN IF NOT EXISTS ttp VARCHAR(255) NULL,
    ADD INDEX IF NOT EXISTS idx_orders_is_spam_created (is_spam, created_at),
    ADD INDEX IF NOT EXISTS idx_orders_device_created (device_id, created_at),
    ADD INDEX IF NOT EXISTS idx_orders_ip_hash_created (client_ip_hash, created_at),
    ADD INDEX IF NOT EXISTS idx_orders_phone_created (customer_phone, created_at);

CREATE TABLE IF NOT EXISTS customer_risk_profiles (
    id CHAR(36) PRIMARY KEY,
    phone_normalized VARCHAR(32) NOT NULL UNIQUE,
    last_device_id VARCHAR(128) NULL,
    last_ip_hash VARCHAR(128) NULL,
    trust_status VARCHAR(32) NOT NULL DEFAULT 'NEUTRAL',
    delivered_count INT NOT NULL DEFAULT 0,
    returned_count INT NOT NULL DEFAULT 0,
    cancelled_count INT NOT NULL DEFAULT 0,
    spam_count INT NOT NULL DEFAULT 0,
    last_delivered_at DATETIME(3) NULL,
    notes VARCHAR(255) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_crp_device (last_device_id),
    INDEX idx_crp_trust (trust_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tiktok_conversion_events (
    id CHAR(36) PRIMARY KEY,
    event_id VARCHAR(191) NOT NULL UNIQUE,
    event_name VARCHAR(64) NOT NULL,
    order_number VARCHAR(100) NOT NULL,
    pixel_code VARCHAR(64) NOT NULL,
    event_time BIGINT NOT NULL,
    payload JSON NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT NULL,
    sent_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_tt_capi_status (status),
    INDEX idx_tt_capi_order (order_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
