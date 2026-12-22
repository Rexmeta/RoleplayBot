import { useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { Plus, Trash2, Upload, ChevronDown, ChevronUp, Edit2, X, Check, FileJson } from "lucide-react";

interface FewShotExample {
  id: string;
  dimensionId: string;
  context: string | null;
  transcript: string;
  score: number;
  rationale: string;
  isActive: boolean;
  createdAt: string;
}

interface DraftCard {
  id: string;
  fileName?: string;
  context: string;
  transcript: string;
  score: string;
  rationale: string;
}

function ScoreBadge({ score }: { score: number }) {
  const color =
    score >= 8 ? "bg-green-100 text-green-700 border-green-200"
    : score >= 5 ? "bg-blue-100 text-blue-700 border-blue-200"
    : "bg-red-100 text-red-700 border-red-200";
  return (
    <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full border text-sm font-bold ${color}`}>
      {score}
    </span>
  );
}

function DraftCardEditor({
  draft,
  onSave,
  onCancel,
  isSaving,
  onChange,
}: {
  draft: DraftCard;
  onSave: (draft: DraftCard) => void;
  onCancel: () => void;
  isSaving: boolean;
  onChange: (updated: DraftCard) => void;
}) {
  const { t } = useTranslation();
  const scoreNum = parseInt(draft.score, 10);
  const isScoreValid = !isNaN(scoreNum) && scoreNum >= 1 && scoreNum <= 10;
  const canSave = draft.transcript.trim() && draft.rationale.trim() && isScoreValid;

  return (
    <Card className="p-4 space-y-3 border-slate-200 bg-white">
      {draft.fileName && (
        <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
          <Upload className="h-3.5 w-3.5" />
          {draft.fileName}
        </div>
      )}
      <div>
        <Label className="text-xs text-slate-600">{t("admin.contentManagement.evaluation.fewShot.contextOptional")}</Label>
        <Input
          value={draft.context}
          onChange={(e) => onChange({ ...draft, context: e.target.value })}
          placeholder={t("admin.contentManagement.evaluation.fewShot.contextPlaceholder")}
          className="h-8 text-sm mt-1"
        />
      </div>
      <div>
        <Label className="text-xs text-slate-600">{t("admin.contentManagement.evaluation.fewShot.transcriptRequired")}</Label>
        <Textarea
          value={draft.transcript}
          onChange={(e) => onChange({ ...draft, transcript: e.target.value })}
          placeholder={t("admin.contentManagement.evaluation.fewShot.transcriptPlaceholder")}
          className="text-xs mt-1 font-mono min-h-[140px]"
          rows={12}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-xs text-slate-600">{t("admin.contentManagement.evaluation.fewShot.scoreRangeLabel")}</Label>
          <Input
            type="number"
            min={1}
            max={10}
            value={draft.score}
            onChange={(e) => onChange({ ...draft, score: e.target.value })}
            className={`h-8 text-sm mt-1 ${!isScoreValid && draft.score ? "border-red-400" : ""}`}
            placeholder={t("admin.contentManagement.evaluation.fewShot.scorePlaceholder")}
          />
        </div>
        <div className="flex flex-col justify-end">
          {!isScoreValid && draft.score && (
            <p className="text-xs text-red-500">{t("admin.contentManagement.evaluation.fewShot.scoreInvalid")}</p>
          )}
        </div>
      </div>
      <div>
        <Label className="text-xs text-slate-600">{t("admin.contentManagement.evaluation.fewShot.rationaleRequired")}</Label>
        <Textarea
          value={draft.rationale}
          onChange={(e) => onChange({ ...draft, rationale: e.target.value })}
          placeholder={t("admin.contentManagement.evaluation.fewShot.rationalePlaceholder")}
          className="text-xs mt-1 min-h-[64px]"
          rows={3}
        />
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} className="h-7 text-xs">
          <X className="h-3.5 w-3.5 mr-1" />
          {t("common.cancel")}
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => onSave(draft)}
          disabled={!canSave || isSaving}
          className="h-7 text-xs"
        >
          <Check className="h-3.5 w-3.5 mr-1" />
          {isSaving ? t("admin.contentManagement.evaluation.fewShot.saving") : t("common.save")}
        </Button>
      </div>
    </Card>
  );
}

function SavedExampleCard({
  example,
  onToggleActive,
  onEdit,
  onDelete,
}: {
  example: FewShotExample;
  onToggleActive: (isActive: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  return (
    <Card className={`p-3 space-y-2 border ${example.isActive ? "border-slate-200 bg-white" : "border-slate-100 bg-slate-50 opacity-60"}`}>
      <div className="flex items-center gap-2">
        <ScoreBadge score={example.score} />
        <div className="flex-1 min-w-0">
          {example.context && (
            <p className="text-xs text-slate-500 truncate">{example.context}</p>
          )}
          <p className="text-xs text-slate-400 mt-0.5">
            {new Date(example.createdAt).toLocaleDateString(i18n.resolvedLanguage || i18n.language)}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Switch
            checked={example.isActive}
            onCheckedChange={onToggleActive}
            className="scale-75"
          />
          <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={onEdit}>
            <Edit2 className="h-3.5 w-3.5 text-slate-500" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-6 w-6" onClick={onDelete}>
            <Trash2 className="h-3.5 w-3.5 text-red-500" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>
      {expanded && (
        <div className="space-y-2 pt-1 border-t border-slate-100">
          <div>
            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-0.5">{t("admin.contentManagement.evaluation.fewShot.transcript")}</p>
            <pre className="text-xs bg-slate-50 border border-slate-100 rounded p-2 whitespace-pre-wrap font-mono max-h-48 overflow-y-auto">{example.transcript}</pre>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-0.5">{t("admin.contentManagement.evaluation.fewShot.rationaleLabel")}</p>
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded p-2">{example.rationale}</p>
          </div>
        </div>
      )}
    </Card>
  );
}

type ImportRow = { context?: string | null; transcript: string; score: string | number; rationale: string };

async function parseJsonFile(file: File, mustBeArrayMessage: string): Promise<ImportRow[]> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error(mustBeArrayMessage);
  return parsed as ImportRow[];
}

export function FewShotLearningTab({ dimensionId }: { dimensionId: string }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<DraftCard[]>([]);
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<DraftCard | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const queryKey = ["/api/evaluation-dimensions", dimensionId, "few-shot-examples"];

  const { data: examples = [], isLoading } = useQuery<FewShotExample[]>({
    queryKey,
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/evaluation-dimensions/${dimensionId}/few-shot-examples`);
      return res.json();
    },
    enabled: !!dimensionId,
  });

  const createMutation = useMutation({
    mutationFn: async (data: { context: string | null; transcript: string; score: number; rationale: string }) => {
      const res = await apiRequest("POST", `/api/evaluation-dimensions/${dimensionId}/few-shot-examples`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: t("admin.contentManagement.evaluation.fewShot.saved") });
    },
    onError: (error: any) => {
      toast({ title: t("admin.contentManagement.evaluation.fewShot.saveFailed"), description: error.message || t("admin.contentManagement.common.requestFailed"), variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<FewShotExample> }) => {
      const res = await apiRequest("PATCH", `/api/few-shot-examples/${id}`, patch);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
    },
    onError: (error: any) => {
      toast({ title: t("admin.contentManagement.evaluation.fewShot.updateFailed"), description: error.message || t("admin.contentManagement.common.requestFailed"), variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/few-shot-examples/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      toast({ title: t("admin.contentManagement.evaluation.fewShot.deleted") });
      setDeleteTargetId(null);
    },
    onError: (error: any) => {
      toast({ title: t("admin.contentManagement.evaluation.fewShot.deleteFailed"), description: error.message || t("admin.contentManagement.common.requestFailed"), variant: "destructive" });
    },
  });

  async function handleImportFile(file: File) {
    setIsImporting(true);
    try {
      const url = `/api/evaluation-dimensions/${dimensionId}/few-shot-examples/bulk`;
      let res: Response;

      if (file.name.endsWith(".csv")) {
        const formData = new FormData();
        formData.append("file", file);
        const token = localStorage.getItem("authToken");
        const headers: Record<string, string> = {};
        if (token) headers["Authorization"] = `Bearer ${token}`;
        res = await fetch(url, {
          method: "POST",
          headers,
          body: formData,
          credentials: "include",
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({ message: res.statusText }));
          throw new Error(errBody.message ?? res.statusText);
        }
      } else if (file.name.endsWith(".json")) {
        const rows = await parseJsonFile(file, t("admin.contentManagement.evaluation.fewShot.jsonMustBeArray"));
        res = await apiRequest("POST", url, rows);
      } else {
        throw new Error(t("admin.contentManagement.evaluation.fewShot.unsupportedFileType"));
      }

      const data = await res.json();
      queryClient.invalidateQueries({ queryKey });
      const errorLines =
        data.errors?.length > 0
          ? data.errors
              .slice(0, 3)
              .map((e: any) => t("admin.contentManagement.evaluation.fewShot.importRowError", { row: e.row, message: e.message }))
              .join("\n") + (data.errors.length > 3 ? `\n${t("admin.contentManagement.evaluation.fewShot.importMoreErrors", { count: data.errors.length - 3 })}` : "")
          : undefined;
      toast({
        title: t("admin.contentManagement.evaluation.fewShot.importedCount", { count: data.created }),
        description: errorLines,
        variant: data.created === 0 ? "destructive" : "default",
      });
    } catch (err: any) {
      toast({ title: t("admin.contentManagement.evaluation.fewShot.importFailed"), description: err.message || t("admin.contentManagement.common.requestFailed"), variant: "destructive" });
    } finally {
      setIsImporting(false);
      if (importFileInputRef.current) importFileInputRef.current.value = "";
    }
  }

  function addBlankDraft() {
    const id = Math.random().toString(36).slice(2);
    setDrafts((prev) => [...prev, { id, context: "", transcript: "", score: "", rationale: "" }]);
  }

  async function handleFilesSelected(files: FileList | null) {
    if (!files) return;
    const newDrafts: DraftCard[] = [];
    for (const file of Array.from(files)) {
      if (!file.name.endsWith(".txt")) continue;
      const text = await file.text();
      newDrafts.push({
        id: Math.random().toString(36).slice(2),
        fileName: file.name,
        context: "",
        transcript: text,
        score: "",
        rationale: "",
      });
    }
    if (newDrafts.length > 0) {
      setDrafts((prev) => [...prev, ...newDrafts]);
    }
  }

  async function handleSaveDraft(draft: DraftCard) {
    setSavingDraftId(draft.id);
    try {
      await createMutation.mutateAsync({
        context: draft.context.trim() || null,
        transcript: draft.transcript.trim(),
        score: parseInt(draft.score, 10),
        rationale: draft.rationale.trim(),
      });
      setDrafts((prev) => prev.filter((d) => d.id !== draft.id));
    } finally {
      setSavingDraftId(null);
    }
  }

  function updateDraft(updated: DraftCard) {
    setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  }

  function handleStartEdit(example: FewShotExample) {
    setEditingId(example.id);
    setEditDraft({
      id: example.id,
      context: example.context || "",
      transcript: example.transcript,
      score: String(example.score),
      rationale: example.rationale,
    });
  }

  async function handleSaveEdit(draft: DraftCard) {
    if (!editingId) return;
    setSavingDraftId(editingId);
    try {
      await updateMutation.mutateAsync({
        id: editingId,
        patch: {
          context: draft.context.trim() || null,
          transcript: draft.transcript.trim(),
          score: parseInt(draft.score, 10),
          rationale: draft.rationale.trim(),
        },
      });
      setEditingId(null);
      setEditDraft(null);
      toast({ title: t("admin.contentManagement.evaluation.fewShot.updated") });
    } finally {
      setSavingDraftId(null);
    }
  }

  const [isDragOver, setIsDragOver] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">
            {t("admin.contentManagement.evaluation.fewShot.dimensionIntro")}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => importFileInputRef.current?.click()}
            disabled={isImporting}
            className="h-7 text-xs"
          >
            <FileJson className="h-3.5 w-3.5 mr-1" />
            {isImporting ? t("admin.contentManagement.evaluation.fewShot.importing") : t("admin.contentManagement.evaluation.fewShot.importJsonCsv")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={addBlankDraft} className="h-7 text-xs">
            <Plus className="h-3.5 w-3.5 mr-1" />
            {t("admin.contentManagement.evaluation.fewShot.addManually")}
          </Button>
        </div>
      </div>
      <input
        ref={importFileInputRef}
        type="file"
        accept=".json,.csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleImportFile(file);
        }}
      />

      {/* Drag-and-drop upload zone */}
      <div
        className={`border-2 border-dashed rounded-lg px-4 py-5 text-center cursor-pointer transition-colors ${
          isDragOver ? "border-blue-400 bg-blue-50" : "border-slate-200 bg-slate-50 hover:border-slate-300"
        }`}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          handleFilesSelected(e.dataTransfer.files);
        }}
      >
        <Upload className="h-5 w-5 text-slate-400 mx-auto mb-1.5" />
        <p className="text-xs text-slate-500">
          <span className="font-medium text-slate-700">{t("admin.contentManagement.evaluation.fewShot.dropZoneTitle")}</span>
          <br />
          {t("admin.contentManagement.evaluation.fewShot.dropZoneHint")}
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt"
          multiple
          className="hidden"
          onChange={(e) => handleFilesSelected(e.target.files)}
        />
      </div>

      {/* Draft cards */}
      {drafts.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-500">{t("admin.contentManagement.evaluation.fewShot.draftCards")}</p>
          {drafts.map((draft) => (
            <DraftCardEditor
              key={draft.id}
              draft={draft}
              onChange={updateDraft}
              onSave={handleSaveDraft}
              onCancel={() => setDrafts((prev) => prev.filter((d) => d.id !== draft.id))}
              isSaving={savingDraftId === draft.id}
            />
          ))}
        </div>
      )}

      {/* Saved examples */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-500">
          {t("admin.contentManagement.evaluation.fewShot.savedExamples", { count: examples.length })}
          {examples.filter((e) => e.isActive).length > 0 && (
            <span className="ml-1.5 text-green-600">
              {t("admin.contentManagement.evaluation.fewShot.activeCountParenthetical", { count: examples.filter((e) => e.isActive).length })}
            </span>
          )}
        </p>

        {isLoading && (
          <p className="text-xs text-slate-400 py-2 text-center">{t("admin.contentManagement.evaluation.fewShot.loading")}</p>
        )}

        {!isLoading && examples.length === 0 && (
          <div className="py-6 text-center text-slate-400 text-xs border border-dashed rounded-lg">
            {t("admin.contentManagement.evaluation.fewShot.emptyDimensionExamples")}
          </div>
        )}

        {examples.map((example) => (
          editingId === example.id && editDraft ? (
            <DraftCardEditor
              key={example.id}
              draft={editDraft}
              onChange={setEditDraft}
              onSave={handleSaveEdit}
              onCancel={() => { setEditingId(null); setEditDraft(null); }}
              isSaving={savingDraftId === example.id}
            />
          ) : (
            <SavedExampleCard
              key={example.id}
              example={example}
              onToggleActive={(isActive) => updateMutation.mutate({ id: example.id, patch: { isActive } })}
              onEdit={() => handleStartEdit(example)}
              onDelete={() => setDeleteTargetId(example.id)}
            />
          )
        ))}
      </div>

      <AlertDialog open={deleteTargetId !== null} onOpenChange={(open) => { if (!open) setDeleteTargetId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("admin.contentManagement.evaluation.fewShot.deleteExampleTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("admin.contentManagement.evaluation.fewShot.deleteExampleDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (deleteTargetId) deleteMutation.mutate(deleteTargetId); }}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? t("admin.contentManagement.evaluation.fewShot.deleting") : t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
