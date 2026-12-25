-- ============================================================================
-- Migration 006: Ad Profitability Infrastructure (Visits, Daily Ad Spend, Ads Creative Cache)
-- Compatible with MariaDB 10.5+ / MySQL 8.0+ (Additive & Idempotent)
-- Business dates: Africa/Algiers (YYYY-MM-DD), Timestamps: UTC
-- ============================================================================

CREATE TABLE IF NOT EXISTS visits (
    id CHAR(36) PRIMARY KEY,
    session_id VARCHAR(100) NOT NULL,
    visitor_id VARCHAR(100) NULL,
    visit_date DATE NOT NULL,
    ad_key VARCHAR(128) NOT NULL DEFAULT '__organic__',
    ad_id VARCHAR(128) NULL,
    ad_name VARCHAR(255) NULL,
    adset_id VARCHAR(128) NULL,
    campaign_id VARCHAR(128) NULL,
    utm_source VARCHAR(191) NULL,
    utm_medium VARCHAR(191) NULL,
    utm_campaign VARCHAR(191) NULL,
    utm_content VARCHAR(255) NULL,
    utm_term VARCHAR(255) NULL,
    fbclid TEXT NULL,
    attribution_source VARCHAR(100) NOT NULL DEFAULT 'direct',
    landing_url VARCHAR(512) NULL,
    landing_path VARCHAR(255) NULL,
    referrer VARCHAR(512) NULL,
    device VARCHAR(32) NOT NULL DEFAULT 'desktop',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_visits_session_date_ad (session_id, visit_date, ad_key),
    KEY idx_visits_date_ad (visit_date, ad_id),
    KEY idx_visits_campaign (visit_date, campaign_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ad_spend_daily (
    id CHAR(36) PRIMARY KEY,
    spend_date DATE NOT NULL,
    ad_id VARCHAR(128) NOT NULL,
    ad_name VARCHAR(255) NOT NULL DEFAULT '',
    adset_id VARCHAR(128) NULL,
    adset_name VARCHAR(255) NULL,
    campaign_id VARCHAR(128) NULL,
    campaign_name VARCHAR(255) NULL,
    account_currency VARCHAR(12) NOT NULL DEFAULT 'USD',
    spend_original DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
    spend_usd DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
    usd_to_dzd_rate DECIMAL(12,4) NOT NULL DEFAULT 280.0000,
    spend_dzd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    impressions INT NOT NULL DEFAULT 0,
    clicks INT NOT NULL DEFAULT 0,
    meta_purchases INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_ad_spend_daily_date_ad (spend_date, ad_id),
    KEY idx_ad_spend_daily_date (spend_date),
    KEY idx_ad_spend_daily_campaign (spend_date, campaign_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ads (
    ad_id VARCHAR(128) PRIMARY KEY,
    ad_name VARCHAR(255) NOT NULL DEFAULT '',
    adset_id VARCHAR(128) NULL,
    adset_name VARCHAR(255) NULL,
    campaign_id VARCHAR(128) NULL,
    campaign_name VARCHAR(255) NULL,
    creative_thumbnail TEXT NULL,
    preview_url TEXT NULL,
    effective_status VARCHAR(64) NOT NULL DEFAULT 'UNKNOWN',
    product_id VARCHAR(128) NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_ads_campaign (campaign_id),
    KEY idx_ads_product (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
