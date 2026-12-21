# R4.2A: fiscal calendar dates, without enabling a new company calendar

This candidate keeps the existing January–December calendar for every company. It centralizes month membership, first and last days, and the preceding opening cut in one date-only helper. Posting, annual close and opening, fiscal period labels, and financial statement defaults use those dates. The fiscal period screen shows the actual window. Existing year IDs, fiscal status transitions, ledger rows, explicit report `from` dates, annual declarations, and PDF timezone behavior do not change. No migration or additional settings read is required. A test exercises actual posting and annual close/reopen in a disposable database without the optional settings tables.

## When to enable a company calendar

- In a fresh company, store one audited choice through the company settings path, with the first calendar year as the label (for example, July 2026 through June 2027 = FY 2026) and both dates visible. This naming convention is a proposal for activation, not a change to live labels.
- Validate that no fiscal periods, journal documents, fiscal closing, or declarations need reinterpretation. Coordinate first configuration and first posting/period seeding so neither side can race into a different calendar. Use durable fiscal-period ownership as the accounting source for posting, without reading the optional settings store from inside posting transactions.
- Do not move an existing company's old postings, opening snapshots, closed periods, or tax declarations. An existing-company transition needs its own effective date, any short transition-year treatment, and a verified opening/cutover plan.
- Confirm annual declaration date treatment before enabling non-January accounting. Current Zakat/foreign-income declarations use Jan–Dec and book on Dec 31; do not silently change the basis, backdate an existing provision, or broaden fiscal close behavior. Until a supported policy is agreed, either hold activation or explicitly block unsupported declaration actions for companies on the new calendar. Rates, eligibility and related obligations are outside this candidate.
- Release the posting-lock hardening separately. The calendar foundation does not change cancellation, undo, close/reopen authorization, or concurrent posting vs. period close semantics.

## Reproduce locally

Run `bun test` for the default suite. For the database test, initialize a blank disposable loopback PostgreSQL database with a name beginning `r42_fiscal_calendar_test` from the current Prisma schema. Set `R42_TEST_DATABASE_URL` to that local connection only and run `bun --conditions=react-server test tests/r42-fiscal-calendar-postgres.test.ts`. The fixture removes optional settings tables in that disposable database and must never be pointed at production or a working database. See the same-file guards.
