# RoleplayX marketing handoff

The marketing site links to the authenticated persona picker. It never creates a conversation or grants access. No database migration is required.

1. Import a reviewed package via the existing admin import workflow in staging. Keep private packages, transcripts and receipts outside this repository. The source package ID must be `roleplayx-solutions-<key>`.
2. Check the actual scenario, its public brief, assignment, store entitlement and current published version. Review each translation and run a complete conversation, voice playback and feedback check per language. Only then enable public visibility for approved content.
3. Set RoleplayBot's `ROLEPLAYX_SOLUTION_APPROVALS` to a JSON array of records with fields `key`, `scenarioId`, `versionId`, and `languages`. Use the scenario ID and published version ID from the import receipt. Use only tested languages from en, ko, zh and ja. One record per key. Empty or invalid configuration disables the catalog.
4. Configure the marketing build's `ROLEPLAYX_APP_URL` with the deployed HTTPS origin. Allow that origin in the site's connect policy. Test anonymous GET `/api/scenarios/solution-catalog` without cookies, including cross-origin access. Confirm that only the approved metadata is visible. On page load or return to the tab the site reads the catalog again.
5. Verify `/home?scenarioId=<id>&lang=ko` both signed in and after login on mobile and desktop. Check that no run starts until a persona is selected, unassigned accounts see the library fallback, and resumed conversations retain their language. Verify the portrait, timer, report, and absence of author prompts and rubric snapshots from learner responses.

For full reports, required dimension thresholds use percentages. A minimum of 6 on a 10-point scale is stored as 60. Reissue packages using raw thresholds before rollout. Historical data is not migrated. The quick summary mode has no dimension verdict.

To withdraw a case, revoke application access first, remove its approval and restart with the new configuration. Confirm it disappears from the catalog. Superseded published versions are excluded. A marketing link is never an authorization boundary. To roll back the integration, unset approvals and revert the application change.
