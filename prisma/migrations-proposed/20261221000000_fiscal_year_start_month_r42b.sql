-- Generate-only proposal. Deploy in a separate approved step before the related app code.
-- Existing companies retain Jan 1; no historic financial records are updated.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.companies ADD COLUMN fiscal_year_start_month INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN fiscal_calendar_setup_open BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.companies ADD CONSTRAINT companies_fiscal_year_start_month_range
  CHECK (fiscal_year_start_month BETWEEN 1 AND 12);
COMMIT;
