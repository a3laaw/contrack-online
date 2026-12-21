# R4.3A: Accounting numbering overview

Accounting → Settings → Configuration → Number Sequences is now an admin/developer view of the company currently selected. It reads existing state only through a company-scoped, repeatable-read snapshot. It neither sets policy nor edits allocation. No schema change is required.

## Verified sources for each row

| Series | Current issue paths | Independent evidence displayed |
| --- | --- | --- |
| RV receipts | `src/lib/voucher-server.ts` and `src/app/api/vouchers/grouped/route.ts` share `voucher:RV` | Highest-ID stored receipt carrying `RV-`, with its cancellation status. |
| PV payments | `src/lib/voucher-server.ts`, `src/lib/custody-server.ts`, `src/app/api/custody/route.ts`, payroll pay route share `voucher:PV` | Highest-ID stored payment carrying `PV-`, with its cancellation status. |
| TV transfers | Voucher server's transfer type uses `voucher:TV` | Highest-ID stored transfer carrying `TV-`; other references are separate. |
| CV custody returns | Voucher and custody paths use `voucher:CV` | Highest-ID stored return carrying `CV-`; daily settlement references are separate. |
| SD salary deductions | Voucher salary deduction type and `src/app/api/hr/payroll/[id]/approve/route.ts` share `voucher:SD` | Highest-ID stored deduction carrying `SD-`; payroll payment vouchers remain PV. |
| BT receipt group | `src/app/api/vouchers/grouped/route.ts` allocates `voucher:BT` once and stores it as the reference on individual RV vouchers | Highest-ID receipt carrying a stored `BT-` group reference, explicitly not a voucher number. |
| INV invoices | Invoice route, sales paths, and maintenance server share `voucher:INV`, reconciling against existing invoices on issuance paths | Highest-ID INV invoice as saved (including drafts, void and legacy markers) plus highest-ID approved current-format invoice linked to an issue journal. |
| Journal entries | `src/lib/journal-server.ts` allocates from journal entry numbers, including drafts and posted entries; `src/app/api/journal-entries/route.ts` and bank reconciliation can create numbered drafts | Greatest stored journal number with status and greatest posted journal number. No `number_sequences` row is used or displayed for journals. |

None of these observations certifies the provenance of manually imported numbers. A stored number is not necessarily from the counter, and absence of a counter row is different from a recorded zero. Document evidence is the highest matching row ID, not the largest suffix, latest business date or a forecast. Multiple different sequences intentionally do not collapse into one counter. Claims, subcontract certificates, daily custody group sequences, and operating-module sequences (purchase, stock, maintenance work orders, contracts and customer codes) are not in this core accounting screen; some use different allocation scopes. No formatting changes, edits, counter resets, fiscal/annual restarts or historical renumbering are part of this release.

The optional PostgreSQL suite uses a disposable loopback `r43_numbering_test*` database, seeded from the current schema. Run `bun test --conditions=react-server tests/r43a-numbering-sequences-postgres.test.ts` with `R43A_TEST_DATABASE_URL`. The fixtures check actual role/tenant gates, stale-company protection, missing vs zero and actual records, and run the same read on a read-only transaction.
