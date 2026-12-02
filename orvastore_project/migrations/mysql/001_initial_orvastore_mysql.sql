-- ============================================================================
-- ORVA Store — Hostinger MySQL / MariaDB Complete Schema (35 Tables + 1 View)
-- Compatible with MariaDB 10.6+/11.8+ and MySQL 8.0+
-- Charset: utf8mb4 / utf8mb4_unicode_ci | Engine: InnoDB
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

-- 1. CATALOG & PRODUCTS DOMAIN (7 Tables)
CREATE TABLE IF NOT EXISTS categories (
    id CHAR(36) PRIMARY KEY,
    name VARCHAR(191) NOT NULL UNIQUE,
    slug VARCHAR(191) NOT NULL UNIQUE,
    description TEXT NULL,
    parent_id CHAR(36) NULL,
    icon_name VARCHAR(100) NULL DEFAULT 'folder-tree',
    display_order INT NULL DEFAULT 0,
    active TINYINT(1) NULL DEFAULT 1,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_categories_slug (slug),
    INDEX idx_categories_parent_order (parent_id, display_order),
    CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id) REFERENCES categories(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS collections (
    id CHAR(36) PRIMARY KEY,
    name VARCHAR(191) NOT NULL UNIQUE,
    slug VARCHAR(191) NOT NULL UNIQUE,
    description TEXT NULL,
    display_order INT NULL DEFAULT 0,
    active TINYINT(1) NULL DEFAULT 1,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_collections_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
    id CHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    name_fr VARCHAR(255) NULL,
    slug VARCHAR(191) NOT NULL UNIQUE,
    sku VARCHAR(120) NULL UNIQUE,
    short_description TEXT NULL,
    description LONGTEXT NULL,
    category_id CHAR(36) NULL,
    base_price DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    original_price DECIMAL(14,2) NULL,
    savings DECIMAL(14,2) NULL DEFAULT 0.00,
    currency VARCHAR(10) NULL DEFAULT 'DZD',
    status VARCHAR(20) NULL DEFAULT 'PUBLISHED',
    is_featured TINYINT(1) NULL DEFAULT 1,
    stock_quantity INT NULL DEFAULT 50,
    story LONGTEXT NULL,
    metadata JSON NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_products_slug (slug),
    INDEX idx_products_status (status),
    INDEX idx_products_category (category_id),
    CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_collections (
    product_id CHAR(36) NOT NULL,
    collection_id CHAR(36) NOT NULL,
    PRIMARY KEY (product_id, collection_id),
    CONSTRAINT fk_pc_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_pc_collection FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS variants (
    id CHAR(36) PRIMARY KEY,
    product_id CHAR(36) NOT NULL,
    label VARCHAR(255) NOT NULL,
    sku VARCHAR(120) NULL,
    price_override DECIMAL(14,2) NULL,
    stock INT NULL DEFAULT 0,
    is_available TINYINT(1) NULL DEFAULT 1,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_variants_product (product_id),
    CONSTRAINT fk_variants_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_media (
    id CHAR(36) PRIMARY KEY,
    product_id CHAR(36) NULL,
    variant_id CHAR(36) NULL,
    url TEXT NOT NULL,
    role VARCHAR(32) NULL DEFAULT 'GALLERY',
    alt_text VARCHAR(255) NULL,
    display_order INT NULL DEFAULT 0,
    is_archived TINYINT(1) NULL DEFAULT 0,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_product_media_product (product_id),
    CONSTRAINT fk_pm_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_pm_variant FOREIGN KEY (variant_id) REFERENCES variants(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_private (
    product_id CHAR(36) PRIMARY KEY,
    purchase_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    marketing_cost_per_order DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_pp_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. CUSTOMERS, ORDERS & REQUESTS DOMAIN (4 Tables)
CREATE TABLE IF NOT EXISTS customers (
    id CHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(64) NOT NULL,
    phone2 VARCHAR(64) NULL,
    email VARCHAR(255) NULL,
    wilaya VARCHAR(150) NULL,
    commune VARCHAR(150) NULL,
    address TEXT NULL,
    notes TEXT NULL,
    orders_count INT NULL DEFAULT 1,
    total_spent DECIMAL(14,2) NULL DEFAULT 0.00,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_customers_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS orders (
    id CHAR(36) PRIMARY KEY,
    order_id VARCHAR(100) NOT NULL UNIQUE,
    order_number VARCHAR(100) NOT NULL UNIQUE,
    customer_id CHAR(36) NULL,
    customer_name VARCHAR(255) NULL,
    full_name VARCHAR(255) NULL,
    customer_phone VARCHAR(64) NULL,
    phone VARCHAR(64) NULL,
    customer_phone2 VARCHAR(64) NULL,
    wilaya_code INT NULL,
    wilaya_name VARCHAR(150) NULL,
    wilaya VARCHAR(255) NULL,
    commune_name VARCHAR(150) NULL,
    commune VARCHAR(150) NULL,
    delivery_wilaya VARCHAR(255) NULL,
    delivery_commune VARCHAR(150) NULL,
    delivery_method VARCHAR(32) NULL DEFAULT 'DOMICILE',
    delivery_type VARCHAR(100) NULL DEFAULT 'DOMICILE',
    delivery_address TEXT NULL,
    delivery_time VARCHAR(64) NULL DEFAULT '24 - 48 H',
    origin_hub VARCHAR(64) NULL DEFAULT 'BISKRA_07',
    pack_id VARCHAR(64) NULL,
    product_name VARCHAR(255) NULL,
    product_title VARCHAR(255) NULL,
    quantity INT NULL DEFAULT 1,
    subtotal DECIMAL(14,2) NULL DEFAULT 0.00,
    delivery_fee DECIMAL(14,2) NULL DEFAULT 0.00,
    shipping_fee VARCHAR(64) NULL,
    product_total VARCHAR(64) NULL,
    price_num DECIMAL(14,2) NULL,
    grand_total VARCHAR(64) NULL,
    total DECIMAL(14,2) NULL DEFAULT 0.00,
    total_payable DECIMAL(14,2) NULL DEFAULT 0.00,
    currency VARCHAR(10) NULL DEFAULT 'DZD',
    status VARCHAR(40) NULL DEFAULT 'pending',
    payment_method VARCHAR(32) NULL DEFAULT 'COD',
    payment_status VARCHAR(20) NULL DEFAULT 'UNPAID',
    tracking_code VARCHAR(128) NULL,
    redex_tracking_code VARCHAR(128) NULL,
    redex_tracking_id VARCHAR(128) NULL,
    tracking_url TEXT NULL,
    fb_campaign_id VARCHAR(128) NULL,
    fb_adset_id VARCHAR(128) NULL,
    fb_ad_id VARCHAR(128) NULL,
    fbclid TEXT NULL,
    fbp VARCHAR(255) NULL,
    utm_campaign VARCHAR(191) NULL,
    attribution_source VARCHAR(100) NULL DEFAULT 'direct',
    in_redex TINYINT(1) NULL DEFAULT 0,
    courier VARCHAR(64) NULL DEFAULT 'REDEX',
    courier_provider VARCHAR(64) NULL DEFAULT 'REDEX',
    courier_id VARCHAR(64) NULL DEFAULT 'redex',
    courier_status VARCHAR(128) NULL,
    courier_status_ar VARCHAR(255) NULL,
    normalized_courier_status VARCHAR(64) NULL,
    courier_location_stage VARCHAR(64) NULL,
    courier_last_synced_at DATETIME(3) NULL,
    status_source VARCHAR(64) NULL DEFAULT 'store',
    manual_status_override TINYINT(1) NOT NULL DEFAULT 0,
    external_order_id VARCHAR(128) NULL,
    import_source VARCHAR(64) NULL DEFAULT 'storefront',
    tracking_checkpoints JSON NULL,
    return_fee_dzd DECIMAL(14,2) NULL DEFAULT 0.00,
    driver_name VARCHAR(150) NULL,
    driver_phone VARCHAR(64) NULL,
    current_station VARCHAR(150) NULL,
    desk_info JSON NULL,
    courier_remarks JSON NULL,
    financial_status VARCHAR(64) NULL,
    risk_score DECIMAL(6,2) NULL DEFAULT 0.00,
    risk_level VARCHAR(20) NULL DEFAULT 'LOW',
    risk_decision VARCHAR(20) NULL DEFAULT 'ALLOW',
    risk_reasons JSON NULL,
    customer_notes TEXT NULL,
    operator_notes TEXT NULL,
    notes TEXT NULL,
    remarks JSON NULL,
    store_id VARCHAR(64) NULL DEFAULT 'orvastore',
    client_ip VARCHAR(64) NULL,
    client_user_agent VARCHAR(512) NULL,
    event_source_url VARCHAR(512) NULL,
    device_id VARCHAR(128) NULL,
    client_ip_hash VARCHAR(128) NULL,
    idempotency_key VARCHAR(128) NULL UNIQUE,
    payload_hash VARCHAR(128) NULL,
    unit_price DECIMAL(14,2) NULL,
    total_price DECIMAL(14,2) NULL,
    metadata JSON NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_orders_status (status),
    INDEX idx_orders_customer (customer_id),
    INDEX idx_orders_tracking_code (tracking_code),
    INDEX idx_orders_redex_tracking_code (redex_tracking_code),
    INDEX idx_orders_created_at (created_at),
    INDEX idx_orders_updated_at (updated_at),
    INDEX idx_orders_fb_campaign (fb_campaign_id),
    INDEX idx_orders_utm_campaign (utm_campaign),
    INDEX idx_orders_attr_source (attribution_source),
    INDEX idx_orders_redex_tracking_id (redex_tracking_id),
    INDEX idx_orders_courier_id (courier_id),
    INDEX idx_orders_norm_courier_status (normalized_courier_status),
    INDEX idx_orders_external_order_id (external_order_id),
    CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_items (
    id CHAR(36) PRIMARY KEY,
    order_id VARCHAR(100) NOT NULL,
    product_id CHAR(36) NULL,
    variant_id CHAR(36) NULL,
    pack_id VARCHAR(64) NULL,
    product_name VARCHAR(255) NULL,
    product_name_snapshot VARCHAR(255) NOT NULL,
    variant_label_snapshot VARCHAR(255) NULL,
    unit_price DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    quantity INT NOT NULL DEFAULT 1,
    line_total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_order_items_order_id (order_id),
    CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT,
    CONSTRAINT fk_oi_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
    CONSTRAINT fk_oi_variant FOREIGN KEY (variant_id) REFERENCES variants(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_requests (
    id CHAR(36) PRIMARY KEY,
    customer_name VARCHAR(255) NOT NULL,
    phone VARCHAR(64) NULL,
    wilaya VARCHAR(150) NULL,
    product_wanted VARCHAR(255) NOT NULL,
    message TEXT NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_product_requests_unread (is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. LOGISTICS, RECONCILIATION & COURIERS DOMAIN (12 Tables)
CREATE TABLE IF NOT EXISTS deliveries (
    id CHAR(36) PRIMARY KEY,
    order_id VARCHAR(100) NOT NULL,
    provider VARCHAR(64) NOT NULL DEFAULT 'REDEX',
    tracking_number VARCHAR(128) NOT NULL UNIQUE,
    tracking_url TEXT NULL,
    status VARCHAR(40) NULL DEFAULT 'CREATED',
    carrier_status VARCHAR(128) NULL DEFAULT 'prete_a_expedier',
    carrier_status_ar VARCHAR(255) NULL DEFAULT 'جاهز للإرسال',
    raw_response JSON NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_deliveries_order_id (order_id),
    INDEX idx_deliveries_status (status),
    CONSTRAINT fk_deliveries_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_timeline_events (
    id CHAR(36) PRIMARY KEY,
    order_id VARCHAR(100) NOT NULL,
    event_type VARCHAR(64) NOT NULL DEFAULT 'STATUS_CHANGE',
    title VARCHAR(255) NOT NULL,
    description TEXT NULL,
    actor VARCHAR(128) NOT NULL DEFAULT 'SYSTEM',
    tracking_number VARCHAR(128) NULL,
    metadata JSON NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_timeline_order (order_id),
    CONSTRAINT fk_timeline_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS order_conversions (
    id CHAR(36) PRIMARY KEY,
    order_id VARCHAR(100) NOT NULL,
    source_order_id VARCHAR(100) NULL,
    conversion_sequence INT NOT NULL DEFAULT 1,
    timestamp_utc DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    operator VARCHAR(128) NOT NULL DEFAULT 'Admin',
    reason VARCHAR(255) NOT NULL DEFAULT 'Re-routing',
    override_applied TINYINT(1) NULL DEFAULT 0,
    previous_customer_name VARCHAR(255) NULL,
    new_customer_name VARCHAR(255) NULL,
    previous_phone VARCHAR(64) NULL,
    new_phone VARCHAR(64) NULL,
    previous_wilaya VARCHAR(255) NULL,
    new_wilaya VARCHAR(255) NULL,
    previous_commune VARCHAR(150) NULL,
    new_commune VARCHAR(150) NULL,
    previous_delivery_type VARCHAR(64) NULL,
    new_delivery_type VARCHAR(64) NULL,
    previous_shipping_fee DECIMAL(14,2) NULL,
    new_shipping_fee DECIMAL(14,2) NULL,
    previous_total DECIMAL(14,2) NULL,
    new_total DECIMAL(14,2) NULL,
    financial_difference DECIMAL(14,2) NULL DEFAULT 0.00,
    formatted_courier_note TEXT NULL,
    new_tracking_code VARCHAR(128) NULL,
    courier_tracking_code VARCHAR(128) NULL,
    previous_state JSON NULL,
    new_state JSON NULL,
    diff JSON NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_order_conversions_order_id (order_id),
    CONSTRAINT fk_oc_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS delivery_validation_reconciliations (
    id CHAR(36) PRIMARY KEY,
    operation_id VARCHAR(150) NOT NULL UNIQUE,
    tracking_code VARCHAR(128) NOT NULL,
    order_id VARCHAR(100) NOT NULL,
    carrier_provider VARCHAR(64) NOT NULL DEFAULT 'REDEX',
    ask_collection TINYINT NOT NULL,
    target_carrier_status VARCHAR(64) NOT NULL,
    reconciliation_state VARCHAR(64) NOT NULL,
    carrier_accepted TINYINT(1) NOT NULL DEFAULT 0,
    carrier_accepted_at DATETIME(3) NULL,
    external_carrier_status VARCHAR(128) NULL,
    verified_actor VARCHAR(128) NOT NULL,
    retry_count INT NOT NULL DEFAULT 0,
    last_error TEXT NULL,
    lease_token VARCHAR(128) NULL,
    lease_expires_at DATETIME(3) NULL,
    recovery_receipt_signature TEXT NULL,
    metadata JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_dvr_tracking (tracking_code),
    INDEX idx_dvr_state (reconciliation_state),
    INDEX idx_dvr_order (order_id),
    INDEX idx_dvr_lease (reconciliation_state, lease_expires_at),
    CONSTRAINT fk_dvr_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cod_reconciliations (
    id CHAR(36) PRIMARY KEY,
    order_id VARCHAR(100) NOT NULL UNIQUE,
    expected_amount DECIMAL(14,2) NOT NULL,
    collected_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    difference DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    reconciled_at DATETIME(3) NULL,
    reconciled_by VARCHAR(128) NULL,
    notes TEXT NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT fk_cod_recon_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courier_configurations (
    id VARCHAR(64) PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    name_ar VARCHAR(150) NOT NULL,
    family VARCHAR(32) NOT NULL,
    base_url VARCHAR(255) NOT NULL,
    is_active TINYINT(1) NULL DEFAULT 0,
    is_default TINYINT(1) NULL DEFAULT 0,
    supports_stop_desk TINYINT(1) NULL DEFAULT 1,
    api_key TEXT NULL,
    api_token TEXT NULL,
    api_secret TEXT NULL,
    account_id VARCHAR(128) NULL,
    origin_hub VARCHAR(16) NULL DEFAULT '07',
    webhook_secret TEXT NULL,
    auto_validate TINYINT(1) NOT NULL DEFAULT 0,
    is_external_excel_only TINYINT(1) NOT NULL DEFAULT 0,
    tracking_url_template TEXT NULL,
    rate_limit_snapshot JSON NULL,
    last_synced_at DATETIME(3) NULL,
    store_identifiers JSON NULL,
    config JSON NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS delivery_fees (
    wilaya_id INT NOT NULL,
    service_type VARCHAR(64) NOT NULL DEFAULT 'ecotrack',
    tarif_domicile DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_stopdesk DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_retour DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_pickup DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_echange DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    synced_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (wilaya_id, service_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courier_wilaya_coverage (
    courier_id VARCHAR(64) NOT NULL,
    wilaya_code INT NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    home_enabled TINYINT(1) NOT NULL DEFAULT 1,
    stop_desk_enabled TINYINT(1) NOT NULL DEFAULT 0,
    tarif_domicile DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_stopdesk DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_retour DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_pickup DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    tarif_echange DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    mapped_carrier_wilaya_code INT NULL,
    source VARCHAR(32) NOT NULL DEFAULT 'manual',
    synced_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (courier_id, wilaya_code),
    INDEX idx_cwc_wilaya (wilaya_code, is_active),
    CONSTRAINT fk_cwc_courier FOREIGN KEY (courier_id) REFERENCES courier_configurations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courier_stop_desks (
    id CHAR(36) PRIMARY KEY,
    courier_id VARCHAR(64) NOT NULL,
    station_code VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    wilaya_code INT NOT NULL,
    commune VARCHAR(150) NULL,
    address TEXT NULL,
    phones JSON NULL,
    map_url TEXT NULL,
    working_hours VARCHAR(255) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    synced_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_csd_courier_station (courier_id, station_code),
    INDEX idx_csd_courier_wilaya (courier_id, wilaya_code, is_active),
    CONSTRAINT fk_csd_courier FOREIGN KEY (courier_id) REFERENCES courier_configurations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courier_api_logs (
    id CHAR(36) PRIMARY KEY,
    courier_id VARCHAR(64) NOT NULL,
    endpoint VARCHAR(255) NOT NULL,
    method VARCHAR(16) NOT NULL DEFAULT 'GET',
    status_code INT NULL,
    latency_ms INT NULL,
    rate_limit_remaining INT NULL,
    rate_limit_reset VARCHAR(64) NULL,
    success TINYINT(1) NOT NULL DEFAULT 1,
    error_message TEXT NULL,
    payload_summary JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_cal_courier_created (courier_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reconciliation_imports (
    id CHAR(36) PRIMARY KEY,
    courier_id VARCHAR(64) NOT NULL,
    courier_name VARCHAR(150) NOT NULL,
    source_type VARCHAR(32) NOT NULL,
    file_name VARCHAR(255) NULL,
    file_hash VARCHAR(128) NULL,
    file_role VARCHAR(64) NOT NULL DEFAULT 'courier_export',
    period_start DATETIME(3) NULL,
    period_end DATETIME(3) NULL,
    total_rows INT NOT NULL DEFAULT 0,
    matched_synced INT NOT NULL DEFAULT 0,
    matched_unsynced INT NOT NULL DEFAULT 0,
    store_only INT NOT NULL DEFAULT 0,
    courier_only INT NOT NULL DEFAULT 0,
    duplicates_count INT NOT NULL DEFAULT 0,
    store_owned_returns_count INT NOT NULL DEFAULT 0,
    comparison_vs_previous JSON NULL,
    notification_level VARCHAR(32) NOT NULL DEFAULT 'info',
    notification_message TEXT NULL,
    accounting_snapshot JSON NULL,
    ai_summary LONGTEXT NULL,
    metadata JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_ri_courier_created (courier_id, created_at),
    INDEX idx_ri_file_hash (file_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reconciliation_rows (
    id CHAR(36) PRIMARY KEY,
    import_id CHAR(36) NOT NULL,
    courier_id VARCHAR(64) NOT NULL,
    bucket VARCHAR(32) NOT NULL,
    store_order_id VARCHAR(100) NULL,
    tracking_code VARCHAR(128) NULL,
    reference VARCHAR(150) NULL,
    customer_name VARCHAR(255) NULL,
    customer_phone VARCHAR(64) NULL,
    wilaya_code INT NULL,
    wilaya_name VARCHAR(150) NULL,
    commune VARCHAR(150) NULL,
    store_status VARCHAR(64) NULL,
    courier_status VARCHAR(128) NULL,
    normalized_courier_status VARCHAR(64) NULL,
    cod_amount DECIMAL(14,2) NULL DEFAULT 0.00,
    delivery_fee DECIMAL(14,2) NULL DEFAULT 0.00,
    return_fee DECIMAL(14,2) NULL DEFAULT 0.00,
    financial_status VARCHAR(64) NULL,
    is_store_owned_return TINYINT(1) NOT NULL DEFAULT 0,
    diff JSON NULL,
    resolution_status VARCHAR(32) NOT NULL DEFAULT 'open',
    resolved_at DATETIME(3) NULL,
    raw_row JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_rr_import_bucket (import_id, bucket),
    INDEX idx_rr_tracking (tracking_code),
    INDEX idx_rr_store_order (store_order_id),
    CONSTRAINT fk_rr_import FOREIGN KEY (import_id) REFERENCES reconciliation_imports(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. AI FILES, ADS CAMPAIGNS & META CAPI OUTBOX (3 Tables)
CREATE TABLE IF NOT EXISTS ai_uploaded_files (
    id CHAR(36) PRIMARY KEY,
    file_name VARCHAR(255) NOT NULL,
    file_hash VARCHAR(128) NOT NULL,
    mime_type VARCHAR(128) NULL,
    file_size_bytes INT NOT NULL DEFAULT 0,
    file_role VARCHAR(64) NOT NULL DEFAULT 'orders_export',
    courier_id VARCHAR(64) NULL,
    courier_name VARCHAR(150) NULL,
    period_start DATETIME(3) NULL,
    period_end DATETIME(3) NULL,
    row_count INT NOT NULL DEFAULT 0,
    order_keys JSON NULL,
    parsed_summary JSON NULL,
    accounting_snapshot JSON NULL,
    diff_vs_previous JSON NULL,
    status_alert VARCHAR(32) NOT NULL DEFAULT 'fresh',
    alert_message TEXT NULL,
    raw_preview JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_auf_hash (file_hash),
    INDEX idx_auf_courier_created (courier_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_campaign_links (
    id CHAR(36) PRIMARY KEY,
    product_id CHAR(36) NOT NULL,
    campaign_key VARCHAR(150) NOT NULL,
    campaign_id VARCHAR(128) NULL,
    campaign_name VARCHAR(255) NULL,
    adset_id VARCHAR(128) NULL,
    adset_name VARCHAR(255) NULL,
    ad_id VARCHAR(128) NULL,
    ad_name VARCHAR(255) NULL,
    cost_mode VARCHAR(32) NOT NULL DEFAULT 'meta_live_cpa',
    campaign_spend_usd DECIMAL(14,2) NULL,
    campaign_spend_dzd DECIMAL(14,2) NULL,
    exchange_rate_dzd DECIMAL(10,4) NULL DEFAULT 245.0000,
    attributed_orders_count INT NULL DEFAULT 0,
    computed_cpa_dzd DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    allocation_weight DECIMAL(8,4) NOT NULL DEFAULT 1.0000,
    is_primary TINYINT(1) NOT NULL DEFAULT 0,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    last_synced_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_pcl_product_campaign (product_id, campaign_key),
    INDEX idx_pcl_campaign (campaign_id),
    CONSTRAINT fk_pcl_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS meta_conversion_events (
    id CHAR(36) PRIMARY KEY,
    event_name VARCHAR(64) NOT NULL,
    event_id VARCHAR(191) NOT NULL,
    order_id VARCHAR(100) NULL,
    pixel_id VARCHAR(64) NOT NULL,
    action_source VARCHAR(32) NOT NULL DEFAULT 'website',
    event_time BIGINT NOT NULL,
    event_source_url VARCHAR(512) NULL,
    user_data JSON NULL,
    custom_data JSON NULL,
    test_event_code VARCHAR(64) NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    attempt_count INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 8,
    next_attempt_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    lease_token VARCHAR(128) NULL,
    lease_expires_at DATETIME(3) NULL,
    http_status INT NULL,
    meta_events_received INT NULL,
    meta_fbtrace_id VARCHAR(128) NULL,
    error_message TEXT NULL,
    sent_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_meta_conversion_events_dedup (event_name, event_id),
    INDEX idx_meta_capi_outbox_due (status, next_attempt_at),
    INDEX idx_meta_capi_outbox_lease (status, lease_expires_at),
    INDEX idx_meta_capi_outbox_order_id (order_id),
    CONSTRAINT fk_mce_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. TIKTOK LEAD GENERATION DOMAIN (6 Tables)
CREATE TABLE IF NOT EXISTS tiktok_connections (
    id CHAR(36) PRIMARY KEY,
    store_id VARCHAR(64) NOT NULL DEFAULT 'orvastore' UNIQUE,
    app_id VARCHAR(128) NOT NULL,
    access_token_encrypted TEXT NOT NULL,
    refresh_token_encrypted TEXT NULL,
    token_encryption_version SMALLINT NOT NULL DEFAULT 1,
    scopes JSON NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'connected',
    token_expires_at DATETIME(3) NULL,
    refresh_expires_at DATETIME(3) NULL,
    selected_advertiser_id VARCHAR(128) NULL,
    connected_by VARCHAR(128) NOT NULL DEFAULT 'admin',
    last_error TEXT NULL,
    connected_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_tc_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tiktok_ad_accounts (
    id CHAR(36) PRIMARY KEY,
    store_id VARCHAR(64) NOT NULL DEFAULT 'orvastore',
    connection_id CHAR(36) NOT NULL,
    advertiser_id VARCHAR(128) NOT NULL UNIQUE,
    advertiser_name VARCHAR(255) NOT NULL,
    currency VARCHAR(16) NOT NULL DEFAULT 'DZD',
    timezone VARCHAR(64) NOT NULL DEFAULT 'Africa/Algiers',
    account_status VARCHAR(64) NOT NULL DEFAULT 'STATUS_ENABLE',
    is_selected TINYINT(1) NOT NULL DEFAULT 0,
    webhook_subscribed TINYINT(1) NOT NULL DEFAULT 0,
    webhook_subscription_id VARCHAR(128) NULL,
    raw_metadata JSON NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_taa_connection_id (connection_id),
    INDEX idx_taa_store_selected (store_id, is_selected),
    CONSTRAINT fk_taa_conn FOREIGN KEY (connection_id) REFERENCES tiktok_connections(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tiktok_forms (
    id CHAR(36) PRIMARY KEY,
    store_id VARCHAR(64) NOT NULL DEFAULT 'orvastore',
    advertiser_id VARCHAR(128) NOT NULL,
    form_id VARCHAR(128) NOT NULL UNIQUE,
    form_name VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    fields_schema JSON NULL,
    sync_enabled TINYINT(1) NOT NULL DEFAULT 0,
    last_synced_at DATETIME(3) NULL,
    total_leads_imported INT NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_tf_advertiser (advertiser_id, sync_enabled),
    CONSTRAINT fk_tf_adv FOREIGN KEY (advertiser_id) REFERENCES tiktok_ad_accounts(advertiser_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tiktok_form_product_mappings (
    id CHAR(36) PRIMARY KEY,
    store_id VARCHAR(64) NOT NULL DEFAULT 'orvastore',
    form_id VARCHAR(128) NOT NULL UNIQUE,
    product_id CHAR(36) NOT NULL,
    pack_id VARCHAR(64) NOT NULL,
    product_name VARCHAR(255) NOT NULL,
    product_price DECIMAL(14,2) NOT NULL,
    default_wilaya_code INT NOT NULL DEFAULT 16,
    default_delivery_type VARCHAR(32) NOT NULL DEFAULT 'DOMICILE',
    auto_create_order TINYINT(1) NOT NULL DEFAULT 1,
    lead_source_label VARCHAR(64) NOT NULL DEFAULT 'tiktok_ads',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_tfpm_product (product_id),
    CONSTRAINT fk_tfpm_form FOREIGN KEY (form_id) REFERENCES tiktok_forms(form_id) ON DELETE CASCADE,
    CONSTRAINT fk_tfpm_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tiktok_leads (
    id CHAR(36) PRIMARY KEY,
    store_id VARCHAR(64) NOT NULL DEFAULT 'orvastore',
    external_lead_id VARCHAR(150) NOT NULL UNIQUE,
    form_id VARCHAR(128) NOT NULL,
    advertiser_id VARCHAR(128) NOT NULL,
    campaign_id VARCHAR(128) NULL,
    campaign_name VARCHAR(255) NULL,
    adgroup_id VARCHAR(128) NULL,
    ad_id VARCHAR(128) NULL,
    customer_name VARCHAR(255) NULL,
    customer_phone_raw VARCHAR(64) NULL,
    customer_phone_normalized VARCHAR(64) NULL,
    phone_valid TINYINT(1) NOT NULL DEFAULT 0,
    wilaya_code INT NULL,
    wilaya_name VARCHAR(150) NULL,
    commune_name VARCHAR(150) NULL,
    delivery_address TEXT NULL,
    mapped_product_id CHAR(36) NULL,
    mapped_product_name VARCHAR(255) NULL,
    order_id VARCHAR(100) NULL,
    sync_status VARCHAR(32) NOT NULL DEFAULT 'pending',
    retry_count INT NOT NULL DEFAULT 0,
    error_message TEXT NULL,
    raw_field_data JSON NULL,
    lead_created_at DATETIME(3) NULL,
    imported_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    INDEX idx_tl_form (form_id),
    INDEX idx_tl_adv (advertiser_id),
    INDEX idx_tl_sync_status (sync_status),
    INDEX idx_tl_order (order_id),
    INDEX idx_tl_imported_at (imported_at),
    CONSTRAINT fk_tl_product FOREIGN KEY (mapped_product_id) REFERENCES products(id) ON DELETE SET NULL,
    CONSTRAINT fk_tl_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tiktok_sync_logs (
    id CHAR(36) PRIMARY KEY,
    store_id VARCHAR(64) NOT NULL DEFAULT 'orvastore',
    advertiser_id VARCHAR(128) NULL,
    form_id VARCHAR(128) NULL,
    trigger_source VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    leads_fetched INT NOT NULL DEFAULT 0,
    leads_imported INT NOT NULL DEFAULT 0,
    orders_created INT NOT NULL DEFAULT 0,
    duplicates_skipped INT NOT NULL DEFAULT 0,
    leads_failed INT NOT NULL DEFAULT 0,
    duration_ms INT NOT NULL DEFAULT 0,
    error_message TEXT NULL,
    details JSON NULL,
    started_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. AUTH REVOCATIONS, AUDIT LOGS & SETTINGS (3 Tables + 1 View)
CREATE TABLE IF NOT EXISTS admin_session_revocations (
    sid VARCHAR(128) PRIMARY KEY,
    revoked_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    expires_at DATETIME(3) NOT NULL,
    reason VARCHAR(128) NULL DEFAULT 'ADMIN_LOGOUT',
    INDEX idx_revocations_expires_at (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
    id CHAR(36) PRIMARY KEY,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(128) NOT NULL,
    action VARCHAR(64) NOT NULL,
    actor VARCHAR(128) NOT NULL DEFAULT 'SYSTEM',
    details JSON NULL,
    ip_address VARCHAR(64) NULL,
    user_agent VARCHAR(512) NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX idx_audit_logs_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_settings (
    id INT PRIMARY KEY,
    brand_name VARCHAR(150) NULL DEFAULT 'ORVA Store',
    brand_name_ar VARCHAR(150) NULL DEFAULT 'متجر أورفا',
    contact_email VARCHAR(255) NULL DEFAULT 'contact@orva-store.com',
    contact_phone VARCHAR(64) NULL DEFAULT '+213 798 28 24 95',
    whatsapp VARCHAR(64) NULL DEFAULT '+213798282495',
    customer_service_phone VARCHAR(64) NULL DEFAULT '0798282495',
    customer_service_email VARCHAR(255) NULL DEFAULT 'support@orva-store.com',
    business_address VARCHAR(255) NULL DEFAULT 'Biskra, Algérie',
    origin_hub_wilaya_code INT NULL DEFAULT 7,
    origin_hub_wilaya_name VARCHAR(100) NULL DEFAULT 'Biskra',
    default_currency VARCHAR(10) NULL DEFAULT 'DZD',
    meta_pixel_id VARCHAR(64) NULL DEFAULT '',
    meta_capi_token TEXT NULL,
    meta_capi_token_encrypted TEXT NULL,
    meta_capi_api_version VARCHAR(16) NULL DEFAULT 'v25.0',
    meta_usd_to_dzd_rate DECIMAL(10,4) NULL DEFAULT 245.0000,
    meta_test_event_code VARCHAR(64) NULL DEFAULT '',
    telegram_bot_token TEXT NULL,
    telegram_chat_id VARCHAR(64) NULL DEFAULT '',
    telegram_alerts_enabled TINYINT(1) NULL DEFAULT 1,
    active_courier_provider VARCHAR(64) NULL DEFAULT 'redex',
    delivery_settings JSON NULL,
    integrations JSON NULL,
    localization JSON NULL,
    reassurance_pillars JSON NULL,
    homepage_content JSON NULL,
    social_links JSON NULL,
    created_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    CONSTRAINT chk_site_settings_singleton CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW public_site_settings AS
SELECT
    brand_name,
    brand_name_ar,
    customer_service_phone,
    origin_hub_wilaya_code,
    origin_hub_wilaya_name,
    default_currency
FROM site_settings
WHERE id = 1;

SET FOREIGN_KEY_CHECKS = 1;
