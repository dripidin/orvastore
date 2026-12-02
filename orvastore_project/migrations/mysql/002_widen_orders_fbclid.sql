-- Widen orders.fbclid so long Meta Ads fbclid click IDs (>255 chars) are never truncated
ALTER TABLE orders
    MODIFY COLUMN fbclid TEXT NULL;

-- Ensure public_site_settings view uses caller security rather than a temporary migration host DEFINER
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
