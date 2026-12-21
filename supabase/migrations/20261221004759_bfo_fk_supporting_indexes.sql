-- Applied to bfo-production on 2026-12-21 (migration 20261221004759).
-- Adds supporting indexes for all 17 foreign keys identified by Supabase's
-- unindexed_foreign_keys advisor. CREATE INDEX is safe to re-run.
CREATE INDEX IF NOT EXISTS idx_gstr2b_records_org_id ON public.gstr2b_records (org_id);
CREATE INDEX IF NOT EXISTS idx_inventory_levels_org_id ON public.inventory_levels (org_id);
CREATE INDEX IF NOT EXISTS idx_inventory_levels_warehouse_id ON public.inventory_levels (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON public.invoice_items (invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_product_id ON public.invoice_items (product_id);
CREATE INDEX IF NOT EXISTS idx_invoices_customer_id ON public.invoices (customer_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account_id ON public.journal_lines (account_id);
CREATE INDEX IF NOT EXISTS idx_memberships_org_id ON public.memberships (org_id);
CREATE INDEX IF NOT EXISTS idx_organizations_created_by_user_id ON public.organizations (created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON public.payments (invoice_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product_id ON public.purchase_items (product_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase_id ON public.purchase_items (purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier_id ON public.purchases (supplier_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON public.sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_stock_moves_product_id ON public.stock_moves (product_id);
CREATE INDEX IF NOT EXISTS idx_stock_moves_warehouse_id ON public.stock_moves (warehouse_id);
CREATE INDEX IF NOT EXISTS idx_warehouses_org_id ON public.warehouses (org_id);
