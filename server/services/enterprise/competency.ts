import { and, desc, eq, isNotNull } from "drizzle-orm";
import {
  competencyVersions as versions,
  scenarios,
  evaluationDimensions as dimensions,
} from "@shared/schema";
import { bind } from "../../../shared/competency";
import { db } from "../../storage/db";
import { assessmentOrg } from "./policy";

export const studioEnabled = () =>
  process.env.COMPETENCY_STUDIO_ENABLED === "true";
export async function choices(
  org: string,
  connection: Pick<typeof db, "select"> = db,
) {
  const rows = await connection
    .select({
      scenario: scenarios.id,
      title: scenarios.title,
      key: dimensions.key,
      label: dimensions.name,
    })
    .from(scenarios)
    .innerJoin(
      dimensions,
      eq(dimensions.criteriaSetId, scenarios.evaluationCriteriaSetId),
    )
    .where(
      and(
        eq(scenarios.organizationId, org),
        eq(scenarios.isDeleted, false),
        eq(dimensions.isActive, true),
      ),
    )
    .orderBy(scenarios.title, dimensions.displayOrder);
  return rows.filter((r) => !assessmentOrg(org, org, r.scenario));
}
export async function bindingFor(
  org: string | null,
  memberOrg: string | null | undefined,
  scenario: string,
) {
  if (
    !studioEnabled() ||
    !org ||
    memberOrg !== org ||
    assessmentOrg(org, memberOrg, scenario)
  )
    return null;
  const [model] = await db
    .select({ rows: versions.rows, version: versions.version })
    .from(versions)
    .where(and(eq(versions.org, org), isNotNull(versions.publishedAt)))
    .orderBy(desc(versions.version))
    .limit(1);
  if (!model) return null;
  const binding = bind(org, scenario, model);
  if (!binding) return null;
  const active = await db
    .select({ key: dimensions.key })
    .from(scenarios)
    .innerJoin(
      dimensions,
      eq(scenarios.evaluationCriteriaSetId, dimensions.criteriaSetId),
    )
    .where(
      and(
        eq(scenarios.organizationId, org),
        eq(scenarios.id, scenario),
        eq(scenarios.isDeleted, false),
        eq(dimensions.isActive, true),
      ),
    );
  return binding.skills.every((s) => active.some((d) => d.key === s.key))
    ? binding
    : null;
}
