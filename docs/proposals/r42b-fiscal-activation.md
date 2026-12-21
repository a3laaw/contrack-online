# R4.2B: Company fiscal-year setup

R4.2A supplies date arithmetic. R4.2B allows a newly created company to pick one non-January start month in Accounting Settings before its first operational write. A fiscal year is named after its starting calendar year (July FY 2025 = 2025-07-01 through 2026-06-30). Companies present before this release remain on January permanently in this flow, even if they currently appear empty. No historical accounting records are rewritten.

## Invariants

- The month and a one-way setup-open flag are company columns. Only supported new-company provisioning starts with setup open. Reference seed data, users, bare customer/supplier/subcontractor contact cards, empty HR team headers, and opening the fiscal periods screen do not count as activity. Adding the first team member does count; so do employee and engineer profiles, payroll, contracts, projects, and operational work records.
- Saving a custom month closes setup and writes the same-settings audit record atomically. The settings endpoint checks the caller role, authenticated tenant, and expected prior value. Use of the old setting is blocked by company-row serialization once the new setting is saved.
- The scoped database client closes setup in the same transaction as the first operational entity write or the first nonzero opening balance. A failed transaction leaves setup open; deleting operational data does not open it again. Existing-tenants and configured-tenants never transition back to setup-open. Draft journals and declarations also close eligibility. Bulk import or first-use operations outside the scoped app client must explicitly preserve this invariant; raw administrative restore is not a path to change an existing tenant calendar.
- Posting, period creation, closing/reopening, and filing mutations use the same tenant row. Fiscal periods remain calendar months but belong to the fiscal year that contains them. Default statement ranges use the applicable start; explicit `from` dates remain available.
- The current annual declaration flow and the filing iXBRL preview/download are off for non-January companies. The HTTP routes return an explanation for creation, approval, and iXBRL. General financial statements and ordinary PDF/CSV exports stay available. No tax rates, law, or declaration arithmetic change.

## Release gate

`prisma/migrations-proposed/20261221000000_fiscal_year_start_month_r42b.sql` is generated for review only. It is a transaction adding two defaulted columns and a month range check. It is not applied by this task. The current application must be kept live until an owner-approved, backed-up schema step adds and verifies those columns. Do not run the pre-existing full migration chain as a substitute. The old app can still read/write January data while the added columns exist, as long as custom activation has not been used. After a custom tenant has started, do not roll the app back to a January-only version without first preventing writes (and exports/filings) on custom tenants. Never drop the new columns on rollback while custom calendar history exists.

## Test routes

Use a fresh isolated loopback fixture pushed from `schema.prisma`; the proposed R4.2B SQL is not executed. Run `tests/r42b-fiscal-activation-postgres.test.ts` with `--conditions=react-server` and `R42B_TEST_DATABASE_URL`; the test validates the fixture host/name before writing. Existing R4.1 settings and R4.2A fiscal suites use their own separate fixtures. The app's invariant does not depend on or read optional settings tables from accounting transactions.
