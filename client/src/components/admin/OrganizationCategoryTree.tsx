import { useCreateRequest } from "@/hooks/useCreateRequest";
import { useLocalizedQuery } from "@/hooks/useLocalizedQuery";
import { NameTranslationFields, saveNameTranslations, useNameTranslations, type TranslationChange } from "@/components/admin/NameTranslationFields";
import { useState, useMemo } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminListFilterBar, ContentEditorRegion, EditorDialog, EditorGroup, Field, submitWith, type EditorSectionDef } from '@/components/admin/contentEditor';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { AutoResizeTextarea } from '@/components/ui/auto-resize-textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useToast } from '@/hooks/use-toast';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { Loader2, Plus, Pencil, Trash2, FolderTree, Building2, ChevronRight, ChevronDown, Folder, FolderOpen, MapPin, ListOrdered } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';

interface UserInfo {
  id: string;
  role: string;
  assignedCompanyId?: string | null;
  assignedOrganizationId?: string | null;
  assignedCategoryId?: string | null;
}

interface Company {
  id: string;
  name: string;
  code: string;
}

interface Organization {
  baseName?: string;
  baseDescription?: string | null;
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  companyId: string;
  isActive: boolean;
  company?: { id: string; name: string; code: string } | null;
}

interface Category {
  baseName?: string;
  baseDescription?: string | null;
  id: string;
  name: string;
  description?: string | null;
  order: number;
  organizationId?: string | null;
  organization?: { id: string; name: string } | null;
  company?: { id: string; name: string } | null;
}

type DialogMode = 'create-org' | 'edit-org' | 'create-category' | 'edit-category' | null;

export function OrganizationCategoryTree() {
  const { t } = useTranslation();
  const orgSections: readonly EditorSectionDef[] = [
    { id: 'company', label: t('orgCategoryTree.form.company'), description: t('orgCategoryTree.form.companyImmutable'), group: t('admin.contentManagement.workspace.groups.organization'), icon: Building2 },
    { id: 'basic', label: t('admin.contentManagement.editorScenario.sections.basic.label'), description: t('orgCategoryTree.subtitle'), group: t('admin.contentManagement.workspace.groups.organization'), icon: FolderTree },
  ];
  const categorySections: readonly EditorSectionDef[] = [
    { id: 'placement', label: t('orgCategoryTree.form.parentOrg'), description: t('orgCategoryTree.form.parentImmutable'), group: t('orgCategoryTree.allCategories'), icon: MapPin },
    { id: 'basic', label: t('admin.contentManagement.editorScenario.sections.basic.label'), description: t('orgCategoryTree.form.description'), group: t('orgCategoryTree.allCategories'), icon: Folder },
    { id: 'display', label: t('orgCategoryTree.form.order'), description: t('orgCategoryTree.form.orderHint'), group: t('orgCategoryTree.allCategories'), icon: ListOrdered },
  ];
  const { toast } = useToast();
  const { user } = useAuth();
  const currentUser = user as UserInfo | null;

  const [expandedOrgs, setExpandedOrgs] = useState<Set<string>>(new Set());
  const [dialogMode, setDialogMode] = useState<DialogMode>(null);
  const [selectedOrganization, setSelectedOrganization] = useState<Organization | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'org' | 'category'; item: Organization | Category } | null>(null);

  const [orgFormData, setOrgFormData] = useState({ name: '', code: '', description: '', companyId: '' });
  const [categoryFormData, setCategoryFormData] = useState({ name: '', description: '', order: 0 });
  const translationsUrl = dialogMode === 'edit-org' && selectedOrganization
    ? `/api/admin/organizations/${selectedOrganization.id}/translations`
    : dialogMode === 'edit-category' && selectedCategory
      ? `/api/categories/${selectedCategory.id}/translations`
      : null;
  const translations = useNameTranslations(translationsUrl);

  // The base record and its translations are separate requests: report a partial save explicitly.
  const saveTranslations = async (baseUrl: () => Promise<string>, changes: TranslationChange[]) => {
    if (!changes.length) return { translationsFailed: false };
    try {
      await saveNameTranslations(await baseUrl(), changes);
      return { translationsFailed: false };
    } catch {
      return { translationsFailed: true };
    } finally {
      queryClient.invalidateQueries({ predicate: query => String(query.queryKey[0]).endsWith('/translations') });
    }
  };
  const saved = (result: { translationsFailed: boolean } | undefined, message: string) => toast(result?.translationsFailed
    ? { title: t('orgCategoryTree.translations.saveFailed'), description: t('orgCategoryTree.translations.saveFailedDescription'), variant: 'destructive' }
    : { title: t('common.success'), description: message });

  const isAdmin = currentUser?.role === 'admin';
  const isCompanyLevelOperator = currentUser?.role === 'operator' &&
    currentUser?.assignedCompanyId &&
    !currentUser?.assignedOrganizationId &&
    !currentUser?.assignedCategoryId;
  const isCategoryLevelOperator = currentUser?.role === 'operator' && currentUser?.assignedCategoryId;
  
  const canManageOrgs = isAdmin || isCompanyLevelOperator;
  const canCreateCategories = isAdmin || isCompanyLevelOperator || (currentUser?.role === 'operator' && currentUser?.assignedOrganizationId);
  const canEditCategories = isAdmin || (currentUser?.role === 'operator' && !isCategoryLevelOperator);
  const canDeleteCategories = isAdmin || (currentUser?.role === 'operator' && !isCategoryLevelOperator);

  const { data: organizations = [], isLoading: orgsLoading } = useLocalizedQuery<Organization[]>('/api/admin/organizations');

  const { data: categories = [], isLoading: categoriesLoading } = useLocalizedQuery<Category[]>('/api/admin/categories');

  const { data: companies = [] } = useQuery<Company[]>({
    queryKey: ['/api/public/companies'],
    enabled: isAdmin,
  });

  const createOrgMutation = useMutation({
    mutationFn: async ({ data, changes }: { data: typeof orgFormData; changes: TranslationChange[] }) => {
      const response = await apiRequest('POST', '/api/admin/organizations', data);
      return saveTranslations(async () => `/api/admin/organizations/${(await response.json()).id}/translations`, changes);
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/organizations'] });
      closeDialog();
      saved(result, t('orgCategoryTree.orgCreated'));
    },
    onError: (error: Error) => {
      toast({ title: t('common.error'), description: error.message, variant: 'destructive' });
    },
  });

  const updateOrgMutation = useMutation({
    mutationFn: async ({ id, updates, changes }: { id: string; updates: Partial<Organization>; changes: TranslationChange[] }) => {
      await apiRequest('PATCH', `/api/admin/organizations/${id}`, updates);
      return saveTranslations(async () => `/api/admin/organizations/${id}/translations`, changes);
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/organizations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/categories'] });
      closeDialog();
      saved(result, t('orgCategoryTree.orgUpdated'));
    },
    onError: (error: Error) => {
      toast({ title: t('common.error'), description: error.message, variant: 'destructive' });
    },
  });

  const deleteOrgMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest('DELETE', `/api/admin/organizations/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/organizations'] });
      setDeleteTarget(null);
      toast({ title: t('common.success'), description: t('orgCategoryTree.orgDeleted') });
    },
    onError: (error: Error) => {
      toast({ title: t('common.error'), description: error.message, variant: 'destructive' });
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: async ({ data, changes }: { data: { name: string; description: string; order: number; organizationId: string }; changes: TranslationChange[] }) => {
      const response = await apiRequest('POST', '/api/admin/categories', data);
      return saveTranslations(async () => `/api/admin/categories/${(await response.json()).id}/translations`, changes);
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/categories'] });
      queryClient.invalidateQueries({ queryKey: ['/api/categories'] });
      closeDialog();
      saved(result, t('orgCategoryTree.categoryCreated'));
    },
    onError: (error: Error) => {
      toast({ title: t('common.error'), description: error.message, variant: 'destructive' });
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: async ({ id, updates, changes }: { id: string; updates: Partial<Category>; changes: TranslationChange[] }) => {
      await apiRequest('PATCH', `/api/admin/categories/${id}`, updates);
      return saveTranslations(async () => `/api/admin/categories/${id}/translations`, changes);
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/categories'] });
      queryClient.invalidateQueries({ queryKey: ['/api/categories'] });
      closeDialog();
      saved(result, t('orgCategoryTree.categoryUpdated'));
    },
    onError: (error: Error) => {
      toast({ title: t('common.error'), description: error.message, variant: 'destructive' });
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest('DELETE', `/api/admin/categories/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/categories'] });
      queryClient.invalidateQueries({ queryKey: ['/api/categories'] });
      setDeleteTarget(null);
      toast({ title: t('common.success'), description: t('orgCategoryTree.categoryDeleted') });
    },
    onError: (error: Error) => {
      toast({ title: t('common.error'), description: error.message, variant: 'destructive' });
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      return await apiRequest('PATCH', `/api/admin/organizations/${id}`, { isActive });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/organizations'] });
    },
    onError: (error: Error) => {
      toast({ title: t('common.error'), description: error.message, variant: 'destructive' });
    },
  });

  const closeDialog = () => {
    translations.reset();
    setDialogMode(null);
    setSelectedOrganization(null);
    setSelectedCategory(null);
    setOrgFormData({ name: '', code: '', description: '', companyId: '' });
    setCategoryFormData({ name: '', description: '', order: 0 });
  };

  const openCreateOrgDialog = () => {
    setDialogMode('create-org');
    setOrgFormData({ name: '', code: '', description: '', companyId: '' });
  };

  const openEditOrgDialog = (org: Organization) => {
    setDialogMode('edit-org');
    setSelectedOrganization(org);
    setOrgFormData({
      name: org.baseName ?? org.name,
      code: org.code || '',
      description: (org.baseName !== undefined ? org.baseDescription : org.description) || '',
      companyId: org.companyId,
    });
  };

  const openCreateCategoryDialog = (org: Organization) => {
    setDialogMode('create-category');
    setSelectedOrganization(org);
    setCategoryFormData({ name: '', description: '', order: 0 });
  };

  const openEditCategoryDialog = (category: Category) => {
    setDialogMode('edit-category');
    setSelectedCategory(category);
    setCategoryFormData({
      name: category.baseName ?? category.name,
      description: (category.baseName !== undefined ? category.baseDescription : category.description) || '',
      order: category.order,
    });
  };

  const handleOrgSubmit = () => {
    if (dialogMode === 'create-org') {
      createOrgMutation.mutate({ data: orgFormData, changes: translations.changes });
    } else if (dialogMode === 'edit-org' && selectedOrganization) {
      updateOrgMutation.mutate({
        id: selectedOrganization.id,
        updates: { name: orgFormData.name, code: orgFormData.code, description: orgFormData.description },
        changes: translations.changes,
      });
    }
  };

  const handleCategorySubmit = () => {
    if (dialogMode === 'create-category' && selectedOrganization) {
      createCategoryMutation.mutate({
        data: { ...categoryFormData, organizationId: selectedOrganization.id },
        changes: translations.changes,
      });
    } else if (dialogMode === 'edit-category' && selectedCategory) {
      updateCategoryMutation.mutate({
        id: selectedCategory.id,
        updates: categoryFormData,
        changes: translations.changes,
      });
    }
  };

  const isOrgDialog = dialogMode === 'create-org' || dialogMode === 'edit-org';
  const isCategoryDialog = dialogMode === 'create-category' || dialogMode === 'edit-category';
  const orgPending = createOrgMutation.isPending || updateOrgMutation.isPending;
  const categoryPending = createCategoryMutation.isPending || updateCategoryMutation.isPending;

  const handleDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'org') {
      deleteOrgMutation.mutate((deleteTarget.item as Organization).id);
    } else {
      deleteCategoryMutation.mutate((deleteTarget.item as Category).id);
    }
  };

  const toggleOrg = (orgId: string) => {
    setExpandedOrgs(prev => {
      const next = new Set(prev);
      if (next.has(orgId)) {
        next.delete(orgId);
      } else {
        next.add(orgId);
      }
      return next;
    });
  };

  const getCategoriesForOrg = (orgId: string) => {
    return categories.filter(cat => cat.organizationId === orgId);
  };

  // 조직/카테고리 검색·필터 상태
  const [treeSearch, setTreeSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [activeFilter, setActiveFilter] = useState('all');

  const filteredOrganizations = useMemo(() => {
    const q = treeSearch.trim().toLowerCase();
    return organizations.filter((org) => {
      if (companyFilter !== 'all' && org.companyId !== companyFilter) return false;
      if (activeFilter === 'active' && !org.isActive) return false;
      if (activeFilter === 'inactive' && org.isActive) return false;
      if (!q) return true;

      const orgHaystack = [org.name, org.baseName, org.code, org.description, org.company?.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (orgHaystack.includes(q)) return true;

      const orgCats = categories.filter((c) => c.organizationId === org.id);
      return orgCats.some((c) =>
        [c.name, c.baseName, c.description].filter(Boolean).join(' ').toLowerCase().includes(q),
      );
    });
  }, [organizations, categories, treeSearch, companyFilter, activeFilter]);

  const isLoading = orgsLoading || categoriesLoading;

  useCreateRequest("organization", openCreateOrgDialog,
    !isLoading && Boolean(canManageOrgs) && !(isAdmin && companies.length === 0));

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FolderTree className="w-5 h-5" />
            {t('orgCategoryTree.title')}
          </CardTitle>
          <p className="text-sm text-muted-foreground mt-1">
            {t('orgCategoryTree.subtitle')}
          </p>
        </div>
        {canManageOrgs && (
          <Button 
            onClick={openCreateOrgDialog} 
            data-testid="button-create-org"
            size="sm"
            disabled={isAdmin && companies.length === 0}
            title={isAdmin && companies.length === 0 ? t('orgCategoryTree.noCompanies') : undefined}
          >
            <Plus className="w-4 h-4 mr-1" />
            {t('orgCategoryTree.addOrg')}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {organizations.length > 0 && (
          <AdminListFilterBar
            testId="org-tree-filter-bar"
            search={treeSearch}
            onSearchChange={setTreeSearch}
            searchPlaceholder={t('orgCategoryTree.searchPlaceholder')}
            totalCount={organizations.length}
            filteredCount={filteredOrganizations.length}
            unitLabel={t('orgCategoryTree.organizationsUnit')}
            extraSummary={<span>{t('orgCategoryTree.allCategories')} <strong className="font-semibold text-slate-800">{categories.length}</strong></span>}
            filters={[
              ...(isAdmin && companies.length > 0
                ? [{
                    id: 'company',
                    label: t('orgCategoryTree.company'),
                    value: companyFilter,
                    onChange: setCompanyFilter,
                    widthClassName: 'w-[160px]',
                    options: [
                      { value: 'all', label: t('orgCategoryTree.allCompanies') },
                      ...companies.map((c) => ({ value: c.id, label: c.name })),
                    ],
                  }]
                : []),
              {
                id: 'active',
                label: t('admin.common.status'),
                value: activeFilter,
                onChange: setActiveFilter,
                widthClassName: 'w-[130px]',
                options: [
                  { value: 'all', label: t('orgCategoryTree.allStatus') },
                  { value: 'active', label: t('orgCategoryTree.active') },
                  { value: 'inactive', label: t('orgCategoryTree.inactive') },
                ],
              },
            ]}
          />
        )}

        {organizations.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Building2 className="w-12 h-12 mx-auto mb-4 opacity-50" />
            <p>{t('orgCategoryTree.empty')}</p>
            {canManageOrgs && (
              <p className="text-sm mt-2">{t('orgCategoryTree.emptyHint')}</p>
            )}
          </div>
        ) : filteredOrganizations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white py-10 text-center">
            <p className="text-sm font-medium text-slate-700">{t('orgCategoryTree.noResults')}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setTreeSearch('');
                setCompanyFilter('all');
                setActiveFilter('all');
              }}
            >
              {t('orgCategoryTree.resetFilters')}
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredOrganizations.map((org) => {
              const allOrgCategories = getCategoriesForOrg(org.id);
              const q = treeSearch.trim().toLowerCase();
              const orgSelfMatches = !q || [org.name, org.baseName, org.code, org.description, org.company?.name].filter(Boolean).join(' ').toLowerCase().includes(q);
              const orgCategories = q && !orgSelfMatches
                ? allOrgCategories.filter((c) => [c.name, c.baseName, c.description].filter(Boolean).join(' ').toLowerCase().includes(q))
                : allOrgCategories;
              const isExpanded = (!!q && !orgSelfMatches) || expandedOrgs.has(org.id);

              return (
                <Collapsible key={org.id} open={isExpanded} onOpenChange={() => toggleOrg(org.id)}>
                  <div className="border rounded-lg">
                    <CollapsibleTrigger asChild>
                      <div className="flex items-center justify-between p-3 hover:bg-slate-50 cursor-pointer transition-colors">
                        <div className="flex items-center gap-2">
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-slate-500" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-500" />
                          )}
                          {isExpanded ? (
                            <FolderOpen className="w-5 h-5 text-amber-500" />
                          ) : (
                            <Folder className="w-5 h-5 text-amber-500" />
                          )}
                          <span className="font-medium">{org.name}</span>
                          {org.code && (
                            <Badge variant="outline" className="text-xs ml-1">
                              {org.code}
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-xs">
                            {orgCategories.length} {t('orgCategoryTree.categoriesCount')}
                          </Badge>
                          {!org.isActive && (
                            <Badge variant="destructive" className="text-xs">
                              {t('admin.common.inactive')}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          {canManageOrgs && (
                            <>
                              <Switch
                                checked={org.isActive}
                                onCheckedChange={(checked) => toggleActiveMutation.mutate({ id: org.id, isActive: checked })}
                              />
                              <Button variant="ghost" size="sm" onClick={() => openEditOrgDialog(org)} data-testid={`button-edit-org-${org.id}`} aria-label={t('orgCategoryTree.editOrgAria', { name: org.name })}>
                                <Pencil className="w-4 h-4" />
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setDeleteTarget({ type: 'org', item: org })}>
                                <Trash2 className="w-4 h-4 text-red-500" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="border-t bg-slate-50/50 p-3">
                        {org.description && (
                          <p className="text-sm text-muted-foreground mb-3 pl-6">{org.description}</p>
                        )}
                        <div className="space-y-2 pl-6">
                          {orgCategories.length === 0 ? (
                            <div className="text-sm text-muted-foreground py-2">
                              {t('orgCategoryTree.noCategories')}
                            </div>
                          ) : (
                            orgCategories.map((category) => (
                              <div
                                key={category.id}
                                className="flex items-center justify-between p-2 bg-white border rounded-md hover:bg-slate-50 transition-colors"
                              >
                                <div className="flex items-center gap-2">
                                  <FolderTree className="w-4 h-4 text-blue-500" />
                                  <span>{category.name}</span>
                                  {category.description && (
                                    <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                                      - {category.description}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1">
                                  {canEditCategories && (
                                    <Button variant="ghost" size="sm" onClick={() => openEditCategoryDialog(category)} data-testid={`button-edit-category-${category.id}`} aria-label={t('orgCategoryTree.editCategoryAria', { name: category.name })}>
                                      <Pencil className="w-3 h-3" />
                                    </Button>
                                  )}
                                  {canDeleteCategories && (
                                    <Button variant="ghost" size="sm" onClick={() => setDeleteTarget({ type: 'category', item: category })}>
                                      <Trash2 className="w-3 h-3 text-red-500" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                            ))
                          )}
                          {canCreateCategories && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="w-full mt-2"
                              onClick={() => openCreateCategoryDialog(org)}
                              data-testid={`button-create-category-${org.id}`}
                            >
                              <Plus className="w-3 h-3 mr-1" />
                              {t('orgCategoryTree.addCategory')}
                            </Button>
                          )}
                        </div>
                      </div>
                    </CollapsibleContent>
                  </div>
                </Collapsible>
              );
            })}
          </div>
        )}
      </CardContent>

      <EditorDialog
        open={isOrgDialog}
        editorKey={`${dialogMode}-${selectedOrganization?.id ?? 'new'}`}
        title={selectedOrganization?.name ?? ''}
        newTitle={t('orgCategoryTree.createOrgDialog.title')}
        breadcrumb={t('orgCategoryTree.title')}
        isNew={dialogMode === 'create-org'}
        revision={JSON.stringify([orgFormData, translations.edits])}
        pending={orgPending}
        onClose={closeDialog}
        onSubmit={submitWith(handleOrgSubmit)}
        sections={orgSections}
        formId="org-tree-org-form"
        saveTestId="button-save-org"
        closeTestId="button-cancel-org"
        saveLabel={dialogMode === 'create-org' ? t('common.create') : t('common.save')}
        saveDisabled={!orgFormData.name.trim() || translations.loading || translations.invalid || (isAdmin && dialogMode === 'create-org' && !orgFormData.companyId)}
      >
        <ContentEditorRegion sections="company">
          <EditorGroup title={t('orgCategoryTree.form.company')}>
            {isAdmin && dialogMode === 'create-org' && companies.length > 0 ? (
              <Field label={t('orgCategoryTree.form.company')} htmlFor="org-tree-company" required>
                <Select
                  value={orgFormData.companyId}
                  onValueChange={(value) => setOrgFormData(prev => ({ ...prev, companyId: value }))}
                >
                  <SelectTrigger id="org-tree-company" data-testid="select-org-company">
                    <SelectValue placeholder={t('orgCategoryTree.form.selectCompany')} />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map(company => (
                      <SelectItem key={company.id} value={company.id}>{company.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : isAdmin && dialogMode === 'edit-org' && selectedOrganization ? (
              <Field label={t('orgCategoryTree.form.company')} htmlFor="org-tree-company-readonly" hint={t('orgCategoryTree.form.companyImmutable')}>
                <Input id="org-tree-company-readonly" value={selectedOrganization.company?.name || ''} readOnly className="bg-slate-100" data-testid="input-org-company-readonly" />
              </Field>
            ) : (
              <p className="text-sm text-slate-600">{t('orgCategoryTree.form.operatorCompanyScope')}</p>
            )}
          </EditorGroup>
        </ContentEditorRegion>
        <ContentEditorRegion sections="basic">
          <EditorGroup title={dialogMode === 'create-org' ? t('orgCategoryTree.createOrgDialog.title') : t('orgCategoryTree.editOrgDialog.title')}>
            <Field label={t('orgCategoryTree.form.orgName')} htmlFor="org-tree-name" required>
              <Input
                id="org-tree-name"
                required
                value={orgFormData.name}
                onChange={(e) => setOrgFormData(prev => ({ ...prev, name: e.target.value }))}
                placeholder={t('orgCategoryTree.form.orgNamePlaceholder')}
                data-testid="input-org-name"
              />
            </Field>
            <Field label={t('orgCategoryTree.form.orgCode')} htmlFor="org-tree-code" optional>
              <Input
                id="org-tree-code"
                value={orgFormData.code}
                onChange={(e) => setOrgFormData(prev => ({ ...prev, code: e.target.value }))}
                placeholder={t('orgCategoryTree.form.orgCodePlaceholder')}
                data-testid="input-org-code"
              />
            </Field>
            <Field label={t('orgCategoryTree.form.description')} htmlFor="org-tree-description" optional>
              <AutoResizeTextarea
                id="org-tree-description"
                value={orgFormData.description}
                onChange={(e) => setOrgFormData(prev => ({ ...prev, description: e.target.value }))}
                placeholder={t('orgCategoryTree.form.descriptionPlaceholder')}
                data-testid="input-org-description"
              />
            </Field>
          </EditorGroup>
          <NameTranslationFields idPrefix="org-translation" translations={translations} />
        </ContentEditorRegion>
      </EditorDialog>

      <EditorDialog
        open={isCategoryDialog}
        editorKey={`${dialogMode}-${selectedCategory?.id ?? selectedOrganization?.id ?? 'new'}`}
        title={selectedCategory?.name ?? ''}
        newTitle={t('orgCategoryTree.createCategoryDialog.title')}
        breadcrumb={t('orgCategoryTree.title')}
        isNew={dialogMode === 'create-category'}
        revision={JSON.stringify([categoryFormData, translations.edits])}
        pending={categoryPending}
        onClose={closeDialog}
        onSubmit={submitWith(handleCategorySubmit)}
        sections={categorySections}
        formId="org-tree-category-form"
        saveTestId="button-save-category"
        closeTestId="button-cancel-category"
        saveLabel={dialogMode === 'create-category' ? t('common.create') : t('common.save')}
        saveDisabled={!categoryFormData.name.trim() || translations.loading || translations.invalid || (dialogMode === 'create-category' && !selectedOrganization)}
      >
        <ContentEditorRegion sections="placement">
          <EditorGroup title={t('orgCategoryTree.form.parentOrg')}>
            <Field label={t('orgCategoryTree.form.parentOrg')} htmlFor="category-parent-org" hint={t('orgCategoryTree.form.parentImmutable')}>
              <Input
                id="category-parent-org"
                readOnly
                className="bg-slate-100"
                value={dialogMode === 'create-category'
                  ? selectedOrganization?.name || ''
                  : selectedCategory?.organization?.name || t('orgCategoryTree.unassigned')}
                data-testid="input-category-parent-org"
              />
            </Field>
          </EditorGroup>
        </ContentEditorRegion>
        <ContentEditorRegion sections="basic">
          <EditorGroup title={dialogMode === 'create-category' ? t('orgCategoryTree.createCategoryDialog.title') : t('orgCategoryTree.editCategoryDialog.title')}>
            <Field label={t('orgCategoryTree.form.categoryName')} htmlFor="category-name" required>
              <Input
                id="category-name"
                required
                value={categoryFormData.name}
                onChange={(e) => setCategoryFormData(prev => ({ ...prev, name: e.target.value }))}
                placeholder={t('orgCategoryTree.form.categoryNamePlaceholder')}
                data-testid="input-category-name"
              />
            </Field>
            <Field label={t('orgCategoryTree.form.description')} htmlFor="category-description" optional>
              <AutoResizeTextarea
                id="category-description"
                value={categoryFormData.description}
                onChange={(e) => setCategoryFormData(prev => ({ ...prev, description: e.target.value }))}
                placeholder={t('orgCategoryTree.form.descriptionPlaceholder')}
                data-testid="input-category-description"
              />
            </Field>
          </EditorGroup>
          <NameTranslationFields idPrefix="category-translation" translations={translations} />
        </ContentEditorRegion>
        <ContentEditorRegion sections="display">
          <EditorGroup title={t('orgCategoryTree.form.order')} description={t('orgCategoryTree.form.orderHint')}>
            <Field label={t('orgCategoryTree.form.order')} htmlFor="category-order" optional>
              <Input
                id="category-order"
                type="number"
                value={categoryFormData.order}
                onChange={(e) => setCategoryFormData(prev => ({ ...prev, order: parseInt(e.target.value) || 0 }))}
                data-testid="input-category-order"
              />
            </Field>
          </EditorGroup>
        </ContentEditorRegion>
      </EditorDialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.type === 'org'
                ? t('orgCategoryTree.deleteOrgDialog.title')
                : t('orgCategoryTree.deleteCategoryDialog.title')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.type === 'org'
                ? t('orgCategoryTree.deleteOrgDialog.description', { name: (deleteTarget?.item as Organization)?.name })
                : t('orgCategoryTree.deleteCategoryDialog.description', { name: (deleteTarget?.item as Category)?.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              {(deleteOrgMutation.isPending || deleteCategoryMutation.isPending) && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
