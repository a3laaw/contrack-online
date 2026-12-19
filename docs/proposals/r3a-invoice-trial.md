# R3A invoice print trial (local, synthetic only)

This connects the recovered R3A layout to the invoice-list Print button for `EX-001` only. It is not an issuance or branding-upload feature. The authenticated PDF endpoint still uses the unmodified legacy template for every other invoice, archived invoices, and the direct PDF/POS path. The R3A code is off in production and requires the configured fixture company and invoice IDs, and a new loopback-only database named `contrack_r3a_trial` in development. Vercel auto-deployment is disabled for this trial branch.

The layout is taken from the R3A preview at `dccd95239e46282ed19a9516d5a779b62fcdf2d6` with its restored v2 corrections. It uses this branch's existing R3.2 Arabic font and text shaping. The trial does not load or store any images. The screen explains that images are missing; the generated PDF shows the invoice company's text details with no missing-image notice. Both languages retain the payment register and amounts. Saved descriptions, names and payment method labels are shown as entered.

## Reproduce on a fresh disposable local database

1. Create an empty PostgreSQL database named `contrack_r3a_trial` bound only to `127.0.0.1`. In the test terminal, set `DATABASE_URL` and `DIRECT_URL` to that fresh local database. Do not use any existing or hosted database.
2. Install pinned dependencies (`bun install --frozen-lockfile`), generate Prisma (`bunx prisma generate`) and initialize the schema on that disposable empty database (`bunx prisma db push --skip-generate`). No migration or backfill is part of this branch.
3. Run `bun scripts/seed-local-verify.ts`, then `bun scripts/seed-r3a-invoice-trial.ts`. Set `R3A_TRIAL_COMPANY_ID` and `R3A_TRIAL_INVOICE_ID` to the seed's returned `companyId` and `demoId` respectively. The sample payments are only display fixtures; they do not test accounting posting.
4. Run `bunx next dev --hostname 127.0.0.1` (run Next directly so the database URL is kept). Set `PDF_EXECUTABLE_PATH` to a local Chrome executable if needed. Sign in as the local fixture admin and open Accounting → Billing and Portal → Invoices. Click Print for `EX-001`, switch AR/EN, and open each test PDF. Click Print for `INV-0001` to verify the unchanged legacy output.
5. Expected for `EX-001`: two payment vouchers, KWD 570.000 net / 200.000 paid / 370.000 remaining, invoice details as text, and no missing-image warning inside either PDF.
