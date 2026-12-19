# Permissions v4: review and rollout gates

Base: `31de941e54cf39dcc001460418b7f2025b815058`. Design: [approved v4](https://files.instinct.com/02uny56cp59b).

## Review slice

- `NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW=1` reveals the review screen. It defaults off. The GET only reads a user in the signed-in company admin's own company. The module shortcuts open this same screen with one UI filter. The filter never determines authorization or changes company context.
- Nine starter modules, current configured keys and their sources, module activation and a draft before/after comparison. A legacy screen permission does not prove a scope, a field grant or every server operation. The planner labels unmatched rights and does not assign or recommend cutover.
- The response computes a server-side comparison for reviewed endpoint slices (customer list, some maintenance work-order operations and CRM operations). It reports narrowed, widened, unchanged or unresolved scope, with the legacy grant source, explicit denials and the module-state timestamp. No response certifies cutover. Unreviewed routes and field/output access stay unresolved.
- The custom role planner can copy the proposed accountant template or start empty. It previews operations, scopes and sensitive-field grants separately without giving anyone access. A scope change lists affected fields and requires confirmation. Their existing scopes never widen with the operation. The planner does not copy the legacy accountant preset wholesale; that preset includes cross-module and screen-only keys which must first be mapped.
- Accounting is core. Contracting is active, archived after a disabled row, or never enabled otherwise. The proposed policy evaluator is not applied to legacy routes. It refuses unsupported operations, missing record scope, fields without an independent grant and archive writes. Reactivation requires a fresh contracting generation before new policy writes are allowed.
- The branch's Vercel Git preview is disabled. Do not merge this as an activation or deploy it with database access.

## Isolated role-definition pilot

The optional API saves immutable test role revisions with an atomic audit record, never assignments. Only an authenticated home-company admin can use it. In development it requires both `NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW=1` and `PERMISSIONS_V4_LOCAL_ROLE_PILOT=1`, and both database URLs must name `contrack_permissions_pilot` on `127.0.0.1`. The API is unavailable in production even if flags are set. Previews bind the exact payload, actor/session version, company/module snapshot and previous revision. Expired, changed or conflicting saves require a fresh preview. A new role is not assigned to anyone; editing a role in this pilot changes its definition only.

The additive SQL is in `prisma/migrations-proposed`, outside the production migration directory. To reproduce the integration check, start embedded Postgres, create the disposable local database from the baseline Prisma schema, apply that proposed SQL locally, generate the client, and start Next dev bound to `127.0.0.1:3174` with both flags. Set `DATABASE_URL` and `DIRECT_URL` to `postgresql://contrack@127.0.0.1:5433/contrack_permissions_pilot` for the dev server and `node scripts/test-permissions-v4-pilot.mjs`. That script makes only dummy companies and accounts in that database. It exercises concurrent saves, company isolation, stale preview rejection and the company-locked last-active-admin guard in the existing users API. It does not use production access.

## What blocks activation

1. Compare user by user against an authorized live snapshot and verified route/record semantics. Preserve legacy denials and unmatched overrides as existing customizations. Resolve every proposed expansion or unexplained difference before moving that user. Do not use an invented account or an inferred equivalent.
2. Review each module's route and output paths (including counts, reports, print, exports and nested objects). Verify company and module state before operation and row checks. Use a server-side field projection and reject sensitive writes. Verify that URLs and server exports are protected independently of visible buttons. Verify that the contracting/archive split is enforced on each route, and preserve accounting settlement and independent maintenance.
3. Validate explicit scope relationships. Maintenance technicians are `VisitStaff`, not login identities; branch and assigned scope cannot be derived from text or guessed from record IDs. Do not broaden assigned scope to company-wide to compensate. Consulting and warehouse presets with unverified associations stay incomplete.
4. Before any test assignment, add versioned atomic assignment and audit plus scope-limited delegation. Role-definition preview/publish and last-active-admin serialization are present in the test slice, but no user assignment is present. Role administration, activity activation and operational access remain separate. Test first in a designated company with no production users on the new policy. Review the change with the team before planning production rollout.

The approved staging order is read-only comparison, then an isolated grant/revoke pilot, then reversible cohorts. A role definition or draft alone does not grant access.
