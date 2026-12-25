export interface TableMeta {
  pkCols: readonly string[];
  uuidPk: boolean;
  boolCols: ReadonlySet<string>;
  dateCols: ReadonlySet<string>;
  jsonCols: ReadonlySet<string>;
}

function meta(
  pkCols: readonly string[],
  uuidPk: boolean,
  opts: { bools?: string[]; dates?: string[]; json?: string[] } = {},
): TableMeta {
  return {
    pkCols,
    uuidPk,
    boolCols: new Set(opts.bools ?? []),
    dateCols: new Set(opts.dates ?? []),
    jsonCols: new Set(opts.json ?? []),
  };
}

export const MYSQL_TABLE_META: Record<string, TableMeta> = {
  categories: meta(["id"], true, { bools: ["active"], dates: ["created_at", "updated_at"] }),
  collections: meta(["id"], true, { bools: ["active"], dates: ["created_at", "updated_at"] }),
  products: meta(["id"], true, {
    bools: ["is_featured"],
    dates: ["created_at", "updated_at"],
    json: ["metadata"],
  }),
  product_collections: meta(["product_id", "collection_id"], false),
  variants: meta(["id"], true, { bools: ["is_available"], dates: ["created_at", "updated_at"] }),
  product_media: meta(["id"], true, { bools: ["is_archived"], dates: ["created_at"] }),
  product_private: meta(["product_id"], false, { dates: ["updated_at"] }),
  customers: meta(["id"], true, { dates: ["created_at", "updated_at"] }),
  orders: meta(["id"], true, {
    bools: ["in_redex", "manual_status_override", "is_spam", "wilaya_warning"],
    dates: ["courier_last_synced_at", "delivery_verified_at", "created_at", "updated_at"],
    json: [
      "tracking_checkpoints",
      "desk_info",
      "courier_remarks",
      "risk_reasons",
      "behavioral_signals",
      "remarks",
      "metadata",
    ],
  }),
  customer_risk_profiles: meta(["id"], true, {
    dates: ["last_delivered_at", "created_at", "updated_at"],
  }),
  tiktok_conversion_events: meta(["id"], true, {
    dates: ["sent_at", "created_at", "updated_at"],
    json: ["payload"],
  }),
  order_items: meta(["id"], true, { dates: ["created_at"] }),
  product_requests: meta(["id"], true, { bools: ["is_read"], dates: ["created_at"] }),
  deliveries: meta(["id"], true, { dates: ["created_at", "updated_at"], json: ["raw_response"] }),
  order_timeline_events: meta(["id"], true, { dates: ["created_at"], json: ["metadata"] }),
  order_conversions: meta(["id"], true, {
    bools: ["override_applied"],
    dates: ["timestamp_utc", "created_at"],
    json: ["previous_state", "new_state", "diff"],
  }),
  delivery_validation_reconciliations: meta(["id"], true, {
    bools: ["carrier_accepted"],
    dates: ["carrier_accepted_at", "lease_expires_at", "created_at", "updated_at"],
    json: ["metadata"],
  }),
  cod_reconciliations: meta(["id"], true, { dates: ["reconciled_at", "created_at", "updated_at"] }),
  courier_configurations: meta(["id"], false, {
    bools: ["is_active", "is_default", "supports_stop_desk", "auto_validate", "is_external_excel_only"],
    dates: ["last_synced_at", "created_at", "updated_at"],
    json: ["rate_limit_snapshot", "store_identifiers", "config"],
  }),
  delivery_fees: meta(["wilaya_id", "service_type"], false, { dates: ["synced_at"] }),
  courier_wilaya_coverage: meta(["courier_id", "wilaya_code"], false, {
    bools: ["is_active", "home_enabled", "stop_desk_enabled"],
    dates: ["synced_at"],
  }),
  courier_stop_desks: meta(["id"], true, { bools: ["is_active"], dates: ["synced_at"], json: ["phones"] }),
  courier_api_logs: meta(["id"], true, { bools: ["success"], dates: ["created_at"], json: ["payload_summary"] }),
  reconciliation_imports: meta(["id"], true, {
    dates: ["period_start", "period_end", "created_at"],
    json: ["comparison_vs_previous", "accounting_snapshot", "metadata"],
  }),
  reconciliation_rows: meta(["id"], true, {
    bools: ["is_store_owned_return"],
    dates: ["resolved_at", "created_at"],
    json: ["diff", "raw_row"],
  }),
  ai_uploaded_files: meta(["id"], true, {
    dates: ["period_start", "period_end", "created_at"],
    json: ["order_keys", "parsed_summary", "accounting_snapshot", "diff_vs_previous", "raw_preview"],
  }),
  product_campaign_links: meta(["id"], true, {
    bools: ["is_primary", "enabled"],
    dates: ["last_synced_at", "created_at", "updated_at"],
  }),
  meta_conversion_events: meta(["id"], true, {
    dates: ["next_attempt_at", "lease_expires_at", "sent_at", "created_at", "updated_at"],
    json: ["user_data", "custom_data"],
  }),
  tiktok_connections: meta(["id"], true, {
    dates: ["token_expires_at", "refresh_expires_at", "connected_at", "created_at", "updated_at"],
    json: ["scopes"],
  }),
  tiktok_ad_accounts: meta(["id"], true, {
    bools: ["is_selected", "webhook_subscribed"],
    dates: ["created_at", "updated_at"],
    json: ["raw_metadata"],
  }),
  tiktok_forms: meta(["id"], true, {
    bools: ["sync_enabled"],
    dates: ["last_synced_at", "created_at", "updated_at"],
    json: ["fields_schema"],
  }),
  tiktok_form_product_mappings: meta(["id"], true, {
    bools: ["auto_create_order"],
    dates: ["created_at", "updated_at"],
  }),
  tiktok_leads: meta(["id"], true, {
    bools: ["phone_valid"],
    dates: ["lead_created_at", "imported_at", "created_at", "updated_at"],
    json: ["raw_field_data"],
  }),
  tiktok_sync_logs: meta(["id"], true, {
    dates: ["started_at", "completed_at", "created_at"],
    json: ["details"],
  }),
  admin_session_revocations: meta(["sid"], false, { dates: ["revoked_at", "expires_at"] }),
  audit_logs: meta(["id"], true, { dates: ["created_at"], json: ["details"] }),
  site_settings: meta(["id"], false, {
    bools: ["telegram_alerts_enabled"],
    dates: ["created_at", "updated_at"],
    json: [
      "delivery_settings",
      "integrations",
      "localization",
      "reassurance_pillars",
      "homepage_content",
      "social_links",
    ],
  }),
  public_site_settings: meta([], false),
  abandoned_orders: meta(["id"], false, { dates: ["created_at", "updated_at"] }),
  visits: meta(["id"], true, { dates: ["created_at"] }),
  ad_spend_daily: meta(["id"], true, { dates: ["created_at", "updated_at"] }),
  ads: meta(["ad_id"], false, { dates: ["updated_at"] }),
};

export const ALLOWED_TABLES = new Set(Object.keys(MYSQL_TABLE_META));
