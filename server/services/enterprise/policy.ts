export type Principal = {
  id: string;
  role: string;
  organizationId: string | null;
  assignedOrganizationId: string | null;
  assignedCategoryId: string | null;
  isActive: boolean;
  isAnonymized: boolean;
};
export function staffOrg(user: Principal | undefined) {
  if (
    !user?.id ||
    !user.isActive ||
    user.isAnonymized ||
    !["operator", "admin"].includes(user.role)
  )
    return null;
  return user.assignedOrganizationId || user.organizationId || null;
}
export function hrOrg(user: Principal | undefined, requested: unknown) {
  const org = staffOrg(user);
  if (
    !org ||
    user?.assignedCategoryId ||
    (requested !== undefined && requested !== org)
  )
    return null;
  return org;
}
// Invalid configuration must not turn private coaching into an assessment.
export function privateScenarios(
  org: string,
  config = process.env.SKILLS_COACH_MAPPINGS,
): string[] | null {
  if (!config) return [];
  try {
    const rows = JSON.parse(config);
    if (
      !Array.isArray(rows) ||
      rows.some(
        (r) =>
          typeof r?.org !== "string" ||
          !r.org ||
          typeof r.scenario !== "string" ||
          !r.scenario,
      )
    )
      return null;
    return rows.filter((r) => r.org === org).map((r) => r.scenario);
  } catch {
    return null;
  }
}

// Bind purpose at server-side enrollment. Old, private and ambiguous runs stay private.
export function assessmentOrg(
  org: string | null | undefined,
  memberOrg: string | null | undefined,
  scenario: string,
  config = process.env.ENTERPRISE_ASSESSMENTS,
) {
  if (!org || org !== memberOrg || !scenario || !config) return null;
  const hidden = privateScenarios(org);
  if (!hidden || hidden.includes(scenario)) return null;
  try {
    const list = JSON.parse(config);
    return Array.isArray(list) &&
      list.some((row) => row?.org === org && row.scenario === scenario)
      ? org
      : null;
  } catch {
    return null;
  }
}
