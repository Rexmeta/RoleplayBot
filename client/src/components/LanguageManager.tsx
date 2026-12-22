import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ContentEditorRegion, EditorDialog, EditorGroup, Field, FieldGrid, submitWith, type EditorSectionDef } from "@/components/admin/contentEditor";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Loader2, Plus, Pencil, Trash2, Languages, Globe, ListOrdered } from "lucide-react";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

interface SupportedLanguage {
  code: string;
  name: string;
  nativeName: string;
  isActive: boolean;
  isDefault: boolean;
  displayOrder: number;
  createdAt: string;
}

const LANGUAGE_SECTIONS: readonly EditorSectionDef[] = [
  { id: "identity", get label() { return i18n.t("adminConsole.language.info"); }, get description() { return i18n.t("adminConsole.language.infoDesc"); }, get group() { return i18n.t("adminConsole.language.group"); }, icon: Languages },
  { id: "display", get label() { return i18n.t("adminConsole.language.display"); }, get description() { return i18n.t("adminConsole.language.displayDesc"); }, get group() { return i18n.t("adminConsole.language.group"); }, icon: ListOrdered },
];

export function LanguageManager() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingLanguage, setEditingLanguage] = useState<SupportedLanguage | null>(null);
  const [formData, setFormData] = useState({
    code: "",
    name: "",
    nativeName: "",
    displayOrder: 99,
  });

  const { data: languages = [], isLoading } = useQuery<SupportedLanguage[]>({
    queryKey: ["/api/admin/languages"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const res = await apiRequest("POST", "/api/admin/languages", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/languages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/languages"] });
      setIsDialogOpen(false);
      resetForm();
      toast({ title: t("adminConsole.language.success"), description: t("adminConsole.language.added") });
    },
    onError: (error: Error) => {
      toast({ title: t("adminConsole.language.error"), description: error.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ code, updates }: { code: string; updates: Partial<SupportedLanguage> }) => {
      const res = await apiRequest("PUT", `/api/admin/languages/${code}`, updates);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/languages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/languages"] });
      setIsDialogOpen(false);
      setEditingLanguage(null);
      resetForm();
      toast({ title: t("adminConsole.language.success"), description: t("adminConsole.language.updated") });
    },
    onError: (error: Error) => {
      toast({ title: t("adminConsole.language.error"), description: error.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("DELETE", `/api/admin/languages/${code}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/languages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/languages"] });
      toast({ title: t("adminConsole.language.success"), description: t("adminConsole.language.deleted") });
    },
    onError: (error: Error) => {
      toast({ title: t("adminConsole.language.error"), description: error.message, variant: "destructive" });
    },
  });

  const resetForm = () => {
    setFormData({ code: "", name: "", nativeName: "", displayOrder: 99 });
  };

  const handleOpenDialog = (language?: SupportedLanguage) => {
    if (language) {
      setEditingLanguage(language);
      setFormData({
        code: language.code,
        name: language.name,
        nativeName: language.nativeName,
        displayOrder: language.displayOrder,
      });
    } else {
      setEditingLanguage(null);
      resetForm();
    }
    setIsDialogOpen(true);
  };

  const closeDialog = () => {
    setIsDialogOpen(false);
    setEditingLanguage(null);
  };

  const handleSubmit = () => {
    if (!formData.code || !formData.name || !formData.nativeName) {
      toast({ title: t("adminConsole.language.error"), description: t("adminConsole.language.required"), variant: "destructive" });
      return;
    }

    if (editingLanguage) {
      updateMutation.mutate({
        code: editingLanguage.code,
        updates: {
          name: formData.name,
          nativeName: formData.nativeName,
          displayOrder: formData.displayOrder,
        },
      });
    } else {
      createMutation.mutate(formData);
    }
  };

  const handleToggleActive = (language: SupportedLanguage) => {
    if (language.isDefault) {
      toast({ title: t("adminConsole.language.error"), description: t("adminConsole.language.cannotDisableDefault"), variant: "destructive" });
      return;
    }
    updateMutation.mutate({
      code: language.code,
      updates: { isActive: !language.isActive },
    });
  };

  const handleDelete = (language: SupportedLanguage) => {
    if (language.isDefault) {
      toast({ title: t("adminConsole.language.error"), description: t("adminConsole.language.cannotDeleteDefault"), variant: "destructive" });
      return;
    }
    if (confirm(t("adminConsole.language.confirmDelete", { nativeName: language.nativeName }))) {
      deleteMutation.mutate(language.code);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("adminConsole.language.total")}</CardTitle>
            <Languages className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{languages.length}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("adminConsole.language.activeCount")}</CardTitle>
            <Globe className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {languages.filter((l) => l.isActive).length}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t("adminConsole.language.defaultLanguage")}</CardTitle>
            <Languages className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-lg font-bold">
              {languages.find((l) => l.isDefault)?.nativeName || "-"}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>{t("adminConsole.language.manage")}</CardTitle>
          <Button onClick={() => handleOpenDialog()} size="sm">
            <Plus className="h-4 w-4 mr-2" />
            {t("adminConsole.language.add")}
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminConsole.language.code")}</TableHead>
                    <TableHead>{t("adminConsole.language.name")}</TableHead>
                    <TableHead>{t("adminConsole.language.nativeName")}</TableHead>
                    <TableHead>{t("adminConsole.language.order")}</TableHead>
                    <TableHead>{t("adminConsole.userEditor.state")}</TableHead>
                    <TableHead>{t("adminConsole.language.activation")}</TableHead>
                    <TableHead className="text-right">{t("adminConsole.language.actions")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {languages.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                        {t("adminConsole.language.empty")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    languages
                      .sort((a, b) => a.displayOrder - b.displayOrder)
                      .map((language) => (
                        <TableRow key={language.code}>
                          <TableCell className="font-mono">{language.code}</TableCell>
                          <TableCell>{language.name}</TableCell>
                          <TableCell>{language.nativeName}</TableCell>
                          <TableCell>{language.displayOrder}</TableCell>
                          <TableCell>
                            {language.isDefault ? (
                              <Badge variant="default">{t("adminConsole.language.defaultBadge")}</Badge>
                            ) : language.isActive ? (
                              <Badge variant="secondary">{t("adminConsole.language.active")}</Badge>
                            ) : (
                              <Badge variant="outline">{t("adminConsole.language.inactive")}</Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <Switch
                              checked={language.isActive}
                              onCheckedChange={() => handleToggleActive(language)}
                              disabled={language.isDefault}
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleOpenDialog(language)}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleDelete(language)}
                                disabled={language.isDefault}
                                className="text-red-600 hover:text-red-700"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <EditorDialog
        open={isDialogOpen}
        editorKey={editingLanguage?.code ?? "new"}
        title={editingLanguage ? editingLanguage.nativeName : ""}
        newTitle={t("adminConsole.language.addNew")}
        breadcrumb={t("adminConsole.language.manage")}
        isNew={!editingLanguage}
        revision={JSON.stringify(formData)}
        pending={createMutation.isPending || updateMutation.isPending}
        onClose={closeDialog}
        onSubmit={submitWith(handleSubmit)}
        sections={LANGUAGE_SECTIONS}
        formId="language-editor-form"
        saveTestId="button-save-language"
        saveLabel={editingLanguage ? t("adminConsole.language.edit") : t("adminConsole.language.addAction")}
      >
        <ContentEditorRegion sections="identity">
          <EditorGroup title={t("adminConsole.language.info")} description={editingLanguage ? t("adminConsole.language.editDesc") : t("adminConsole.language.addDesc")}>
            <Field label={t("adminConsole.language.codeLabel")} htmlFor="language-code" required hint={t("adminConsole.language.codeHint")}>
              <Input
                id="language-code"
                required
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toLowerCase() })}
                placeholder={t("adminConsole.language.codePlaceholder")}
                maxLength={10}
                readOnly={!!editingLanguage}
                aria-readonly={!!editingLanguage}
                className={editingLanguage ? "bg-slate-100" : undefined}
              />
            </Field>
            <FieldGrid>
              <Field label={t("adminConsole.language.englishName")} htmlFor="language-name" required>
                <Input
                  id="language-name"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder={t("adminConsole.language.englishPlaceholder")}
                />
              </Field>
              <Field label={t("adminConsole.language.nativeName")} htmlFor="language-native" required>
                <Input
                  id="language-native"
                  required
                  value={formData.nativeName}
                  onChange={(e) => setFormData({ ...formData, nativeName: e.target.value })}
                  placeholder={t("adminConsole.language.nativePlaceholder")}
                />
              </Field>
            </FieldGrid>
          </EditorGroup>
        </ContentEditorRegion>
        <ContentEditorRegion sections="display">
          <EditorGroup title={t("adminConsole.language.display")} description={t("adminConsole.language.orderDesc")}>
            <Field label={t("adminConsole.language.displayOrder")} htmlFor="language-order" optional>
              <Input
                id="language-order"
                type="number"
                value={formData.displayOrder}
                onChange={(e) => setFormData({ ...formData, displayOrder: parseInt(e.target.value) || 0 })}
                min={1}
              />
            </Field>
          </EditorGroup>
        </ContentEditorRegion>
      </EditorDialog>
    </div>
  );
}
