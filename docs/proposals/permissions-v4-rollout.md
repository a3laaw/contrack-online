# Permissions v4: review and rollout gates

Base: `31de941e54cf39dcc001460418b7f2025b815058`. Design: [approved v4](https://files.instinct.com/02uny56cp59b).

## Review slice

- `NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW=1` reveals the review screen. It defaults off. The GET only reads a user in the signed-in company admin's own company. The module shortcuts open this same screen with one UI filter. The filter never determines authorization or changes company context.
- Nine starter modules, current configured keys and their sources, module activation and a draft before/after comparison. A legacy screen permission does not prove a scope, a field grant or every server operation. The planner labels unmatched rights and does not assign or recommend cutover.
- The custom role planner can copy the proposed accountant template or start empty. It previews operations, scopes and sensitive-field grants separately without giving anyone access. It does not copy the legacy accountant preset wholesale; that preset includes cross-module and screen-only keys which must first be mapped.
- Accounting is core. Contracting is active, archived after a disabled row, or never enabled otherwise. The proposed policy evaluator is not applied to legacy routes. It refuses unsupported operations, missing record scope, fields without an independent grant and archive writes. Reactivation requires a fresh contracting generation before new policy writes are allowed.
- The branch's Vercel Git preview is disabled. Do not merge this as an activation or deploy it with database access.

## What blocks activation

1. Compare user by user against an authorized live snapshot and verified route/record semantics. Preserve legacy denials and unmatched overrides as existing customizations. Resolve every proposed expansion or unexplained difference before moving that user. Do not use an invented account or an inferred equivalent.
2. Review each module's route and output paths (including counts, reports, print, exports and nested objects). Verify company and module state before operation and row checks. Use a server-side field projection and reject sensitive writes. Verify that URLs and server exports are protected independently of visible buttons. Verify that the contracting/archive split is enforced on each route, and preserve accounting settlement and independent maintenance.
3. Validate explicit scope relationships. Maintenance technicians are `VisitStaff`, not login identities; branch and assigned scope cannot be derived from text or guessed from record IDs. Do not broaden assigned scope to company-wide to compensate. Consulting and warehouse presets with unverified associations stay incomplete.
4. Before any test assignment, add a versioned server preview, atomic publish/assignment and audit, company-level protection of the last active admin under concurrent updates, and scope-limited delegation. Role administration, activity activation and operational access remain separate. Test first in a designated company with no live users on the new policy. Review the change with the team before planning production rollout.

The approved staging order is read-only comparison, then an isolated grant/revoke pilot, then reversible cohorts. A role definition or draft alone does not grant access.
