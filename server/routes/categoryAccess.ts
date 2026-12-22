import { storage } from "../storage";

export async function checkOperatorCategoryAccess(user: any, categoryId: string): Promise<{ hasAccess: boolean; error?: string }> {
  if (user.role === 'admin') return { hasAccess: true };
  if (user.role !== 'operator') return { hasAccess: false, error: 'Unauthorized' };

  if (!user.assignedCompanyId && !user.assignedOrganizationId && !user.assignedCategoryId) {
    return { hasAccess: false, error: 'Operator must be assigned to manage categories' };
  }

  const category = await storage.getCategory(categoryId);
  if (!category) return { hasAccess: false, error: 'Category not found' };

  if (user.assignedCategoryId) {
    return { hasAccess: category.id === user.assignedCategoryId };
  }

  if (user.assignedOrganizationId) {
    return { hasAccess: category.organizationId === user.assignedOrganizationId };
  }

  if (user.assignedCompanyId && category.organizationId) {
    const org = await storage.getOrganization(category.organizationId);
    return { hasAccess: org?.companyId === user.assignedCompanyId };
  }

  return { hasAccess: false };
}
