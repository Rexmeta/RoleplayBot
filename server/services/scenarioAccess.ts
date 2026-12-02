import { storage } from "../storage";
import { getOperatorAccessibleCategoryIds } from "../routes/routerHelpers";

/**
 * Category IDs a member may use through organization permissions.
 * Returns null for administrators (unrestricted). A member without any
 * organization/category assignment gets an empty list, never "everything".
 */
export async function getMemberAccessibleCategoryIds(user: any): Promise<string[] | null> {
  if (!user) return [];
  if (user.role === "admin") return null;
  if (user.role === "operator") return getOperatorAccessibleCategoryIds(user);

  const ids = new Set<string>();
  if (user.assignedCategoryId) ids.add(user.assignedCategoryId);

  const orgIds = new Set<string>();
  if (user.assignedOrganizationId) orgIds.add(user.assignedOrganizationId);
  if (user.organizationId) orgIds.add(user.organizationId);
  if (user.companyId && orgIds.size === 0) {
    const orgs = await storage.getAllOrganizations();
    orgs.filter((o: any) => o.companyId === user.companyId).forEach((o: any) => orgIds.add(o.id));
  }
  if (orgIds.size > 0) {
    const categories = await storage.getAllCategories();
    // 비활성 조직의 카테고리는 외부 연결에 쓸 수 없다.
    const orgs = await storage.getAllOrganizations();
    const activeOrgIds = new Set(orgs.filter((o: any) => o.isActive !== false).map((o: any) => o.id));
    categories
      .filter((c: any) => c.organizationId && orgIds.has(c.organizationId) && activeOrgIds.has(c.organizationId))
      .forEach((c: any) => ids.add(c.id));
  }
  return Array.from(ids);
}
