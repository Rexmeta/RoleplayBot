# Mothle · More than learning

Marketing origin https://mothle.com. The current app origin is https://augur.kr. Target https://role.mothle.com after DNS, TLS and sign-in callbacks are verified.

## Staging and release

1. Run `npx tsx scripts/checkMothleLaunch.ts` locally. It uses synthetic records only.
2. In the intended app environment run `npx tsx scripts/checkMothleReadiness.ts`. This reads 14 solution bindings from the configured database. Exit 1 indicates incomplete four-language coverage. Exit 2 indicates an inspection failure. Check duplicates and missing packages before publishing. Never upload the report to public analytics.
3. Use the existing content import and publishing process. For each reviewed translation confirm title, briefing, persona voice, safety boundaries and scoring criteria. A translated title alone cannot establish instructional quality. Configure ROLEPLAYX_SOLUTION_APPROVALS as a JSON array of reviewed key, scenarioId, versionId and languages values. Do not copy the inspection report directly or commit approvals. A replacement published version needs new approval.
4. Run `npm run validate:solution-catalog` and inspect GET /api/scenarios/solution-catalog without credentials. Expect HTTP 200 and a cases array. Compare the result with /api/availability/ on Mothle. Missing approvals must not enable live links.
5. Follow a case through authentication. The picker rechecks the requested tuple before loading the user library. Verify that revoking approval during login prevents automatic selection. This check does not replace server-side access, session creation, immutable version binding, assessment or payment controls.
6. Test a real session, assessment, retry and account isolation on desktop and mobile in each offered language before promoting the site. Keep pilots disabled until fulfillment, refunds and billing have passed a real provider sandbox check.
