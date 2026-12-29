import { personaXText as tx } from "@/lib/personaXText";
import { useTranslation } from "react-i18next";
import { useState, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { toMediaUrl } from "@/lib/mediaUrl";
import { useUpload } from "@/hooks/use-upload";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  X, Camera, ImageIcon, Plus, Sparkles,
  ChevronUp, ChevronDown, Globe, Lock, Wand2, Loader2, RefreshCw
} from "lucide-react";

export interface PersonaEditData {
  id: string;
  name: string;
  description: string;
  greeting: string;
  avatarUrl: string | null;
  expressions?: Record<string, string> | null;
  personality: { traits: string[]; communicationStyle: string; background: string; speechStyle: string } | null;
  tags: string[];
  isPublic: boolean;
  [key: string]: any;
}

interface EditorForm {
  name: string; description: string; greeting: string;
  communicationStyle: string; background: string; speechStyle: string;
  traits: string; tags: string; isPublic: boolean;
}
const EMPTY_FORM: EditorForm = {
  name: "", description: "", greeting: "", communicationStyle: "",
  background: "", speechStyle: "", traits: "", tags: "", isPublic: false,
};

export const EXPRESSION_KEYS = [
  { key: 'neutral', label: '중립', emoji: '😐' },
  { key: 'happy', get label() { return tx("t17"); }, emoji: '😊' },
  { key: 'sad', get label() { return tx("t18"); }, emoji: '😢' },
  { key: 'angry', get label() { return tx("t19"); }, emoji: '😠' },
  { key: 'surprised', get label() { return tx("t20"); }, emoji: '😲' },
  { key: 'curious', get label() { return tx("t21"); }, emoji: '🤔' },
  { key: 'anxious', get label() { return tx("t22"); }, emoji: '😰' },
  { key: 'tired', get label() { return tx("t23"); }, emoji: '😩' },
  { key: 'disappointed', get label() { return tx("t24"); }, emoji: '😞' },
  { key: 'confused', get label() { return tx("t25"); }, emoji: '😕' },
];

export default function PersonaEditorModal({ persona, onClose, onSaved }: {
  persona: PersonaEditData | null;
  onClose: () => void;
  onSaved: (p: PersonaEditData) => void;
}) {
  useTranslation();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const expressionInputRef = useRef<HTMLInputElement>(null);
  const uploadingEmotionRef = useRef<string | null>(null);
  const { uploadFile, isUploading } = useUpload();

  const [avatarUrl, setAvatarUrl] = useState<string | null>(persona?.avatarUrl || null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    persona?.avatarUrl ? toMediaUrl(persona.avatarUrl) : null
  );

  const [expressions, setExpressions] = useState<Record<string, string>>(
    persona?.expressions || {}
  );
  const [expressionPreviews, setExpressionPreviews] = useState<Record<string, string>>(() => {
    if (!persona?.expressions) return {};
    const previews: Record<string, string> = {};
    for (const [k, v] of Object.entries(persona.expressions)) {
      previews[k] = toMediaUrl(v);
    }
    return previews;
  });
  const [uploadingEmotion, setUploadingEmotion] = useState<string | null>(null);
  const [showExpressions, setShowExpressions] = useState(
    !!(persona?.expressions && Object.keys(persona.expressions).length > 0)
  );

  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isGeneratingExpressions, setIsGeneratingExpressions] = useState(false);
  const [expressionProgress, setExpressionProgress] = useState<{ done: number; total: number } | null>(null);
  const [generatingExpressionKey, setGeneratingExpressionKey] = useState<string | null>(null);

  const [form, setForm] = useState<EditorForm>(() => {
    if (!persona) return EMPTY_FORM;
    const pers = persona.personality || { traits: [], communicationStyle: "", background: "", speechStyle: "" };
    return {
      name: persona.name,
      description: persona.description,
      greeting: persona.greeting,
      communicationStyle: pers.communicationStyle || "",
      background: pers.background || "",
      speechStyle: pers.speechStyle || "",
      traits: (pers.traits || []).join(", "),
      tags: (persona.tags || []).join(", "),
      isPublic: persona.isPublic,
    };
  });
  const set = (k: keyof EditorForm, v: any) => setForm(prev => ({ ...prev, [k]: v }));

  const syncNeutralExpression = (objectPath: string, previewSrc: string) => {
    setExpressions(prev => ({ ...prev, neutral: objectPath }));
    setExpressionPreviews(prev => ({ ...prev, neutral: previewSrc }));
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setAvatarPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    const result = await uploadFile(file);
    if (result) {
      setAvatarUrl(result.objectPath);
      syncNeutralExpression(result.objectPath, toMediaUrl(result.objectPath));
    } else {
      toast({ title: tx("t26"), variant: "destructive" });
    }
    e.target.value = "";
  };

  const handleExpressionSlotClick = (emotionKey: string) => {
    uploadingEmotionRef.current = emotionKey;
    expressionInputRef.current?.click();
  };

  const handleExpressionSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const emotionKey = uploadingEmotionRef.current;
    if (!file || !emotionKey) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      setExpressionPreviews(prev => ({ ...prev, [emotionKey]: ev.target?.result as string }));
    };
    reader.readAsDataURL(file);

    setUploadingEmotion(emotionKey);
    const result = await uploadFile(file);
    setUploadingEmotion(null);

    if (result) {
      setExpressions(prev => ({ ...prev, [emotionKey]: result.objectPath }));
    } else {
      toast({ title: tx("t27"), variant: "destructive" });
      setExpressionPreviews(prev => { const n = { ...prev }; delete n[emotionKey]; return n; });
    }
    e.target.value = "";
    uploadingEmotionRef.current = null;
  };

  const handleRemoveExpression = (emotionKey: string, ev: React.MouseEvent) => {
    ev.stopPropagation();
    setExpressions(prev => { const n = { ...prev }; delete n[emotionKey]; return n; });
    setExpressionPreviews(prev => { const n = { ...prev }; delete n[emotionKey]; return n; });
  };

  const handleGenerateImage = async () => {
    if (!persona?.id || isGeneratingImage) return;
    setIsGeneratingImage(true);
    try {
      const traits = form.traits.split(",").map(t => t.trim()).filter(Boolean);
      const res = await apiRequest("POST", `/api/user-personas/${persona.id}/generate-image`, {
        name: form.name.trim(),
        description: form.description.trim(),
        personality: { traits, background: form.background.trim() },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.details || err.error || tx("t28"));
      }
      const data = await res.json();
      setAvatarUrl(data.objectPath);
      setAvatarPreview(toMediaUrl(data.objectPath));
      syncNeutralExpression(data.objectPath, toMediaUrl(data.objectPath));
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas/discover"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas/featured"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas", persona.id] });
      toast({ title: tx("t29") });
    } catch (err: any) {
      toast({
        title: tx("t30"),
        description: err.message || tx("t31"),
        variant: "destructive"
      });
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleGenerateExpressions = async () => {
    if (!persona?.id || isGeneratingExpressions || !avatarUrl) return;
    setIsGeneratingExpressions(true);
    if (!showExpressions) setShowExpressions(true);

    const EMOTIONS = ['happy', 'sad', 'angry', 'surprised', 'curious', 'anxious', 'tired', 'disappointed', 'confused'];
    const total = EMOTIONS.length;
    setExpressionProgress({ done: 0, total });

    let successCount = 0;
    let lastError: string | null = null;

    for (let i = 0; i < EMOTIONS.length; i++) {
      const emotion = EMOTIONS[i];
      try {
        const res = await apiRequest("POST", `/api/user-personas/${persona.id}/generate-expression/${emotion}`, {});
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.details || err.error || tx("t32", { p0: emotion }));
        }
        const data = await res.json();
        setExpressions(prev => ({ ...prev, [emotion]: data.objectPath }));
        setExpressionPreviews(prev => ({ ...prev, [emotion]: toMediaUrl(data.objectPath) }));
        successCount++;
      } catch (err: any) {
        lastError = err.message;
      }
      setExpressionProgress({ done: i + 1, total });
    }

    queryClient.invalidateQueries({ queryKey: ["/api/user-personas"] });
    queryClient.invalidateQueries({ queryKey: ["/api/user-personas/discover"] });
    setIsGeneratingExpressions(false);
    setExpressionProgress(null);

    if (successCount === total) {
      toast({ title: tx("t33", { p0: successCount }) });
    } else if (successCount > 0) {
      toast({ title: tx("t34", { p0: successCount, p1: total }), description: lastError || undefined, variant: "destructive" });
    } else {
      toast({ title: tx("t35"), description: lastError || tx("t31"), variant: "destructive" });
    }
  };

  const handleRegenerateExpression = async (emotionKey: string, ev: React.MouseEvent) => {
    ev.stopPropagation();
    if (!persona?.id || generatingExpressionKey) return;
    setGeneratingExpressionKey(emotionKey);
    try {
      const res = await apiRequest("POST", `/api/user-personas/${persona.id}/generate-expression/${emotionKey}`, {});
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.details || err.error || tx("t36"));
      }
      const data = await res.json();
      setExpressions(prev => ({ ...prev, [emotionKey]: data.objectPath }));
      setExpressionPreviews(prev => ({ ...prev, [emotionKey]: toMediaUrl(data.objectPath) }));
      toast({ title: tx("t37") });
    } catch (err: any) {
      toast({
        title: tx("t38"),
        description: err.message || tx("t31"),
        variant: "destructive"
      });
    } finally {
      setGeneratingExpressionKey(null);
    }
  };

  const saveMutation = useMutation({
    mutationFn: (payload: any) => persona
      ? apiRequest("PUT", `/api/user-personas/${persona.id}`, payload).then(r => r.json())
      : apiRequest("POST", "/api/user-personas", payload).then(r => r.json()),
    onSuccess: (data: PersonaEditData) => {
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas/discover"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas/featured"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user-personas", persona?.id] });
      toast({ title: persona ? tx("t39") : tx("t40") });
      onSaved(data);
    },
    onError: () => toast({ title: tx("t41"), variant: "destructive" }),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    saveMutation.mutate({
      name: form.name.trim(),
      description: form.description.trim(),
      greeting: form.greeting.trim() || tx("t42", { p0: form.name.trim() }),
      avatarUrl,
      expressions: Object.keys(expressions).length > 0 ? expressions : null,
      personality: {
        traits: form.traits.split(",").map(t => t.trim()).filter(Boolean),
        communicationStyle: form.communicationStyle.trim(),
        background: form.background.trim(),
        speechStyle: form.speechStyle.trim(),
      },
      tags: form.tags.split(",").map(t => t.trim()).filter(Boolean),
      isPublic: form.isPublic,
    });
  };

  const initials = form.name.slice(0, 2).toUpperCase() || "?";
  const expressionCount = Object.keys(expressions).length;
  const canGenerateImage = !!persona?.id && !isGeneratingImage && !isUploading;
  const canGenerateExpressions = !!persona?.id && !!avatarUrl && !isGeneratingExpressions && !isGeneratingImage;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between p-5 border-b">
          <h2 className="text-lg font-bold text-slate-900">{persona ? tx("t43") : tx("t44")}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4">

          {/* 아바타 업로드 + AI 생성 */}
          <div className="flex flex-col items-center gap-2 pb-2">
            <div className="relative group cursor-pointer" onClick={() => !isGeneratingImage && fileInputRef.current?.click()}>
              {isGeneratingImage ? (
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-violet-400 to-purple-600 flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-white animate-spin" />
                </div>
              ) : avatarPreview ? (
                <img src={avatarPreview} alt="avatar" className="w-20 h-20 rounded-full object-cover border-2 border-slate-200" />
              ) : (
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-white font-bold text-xl">
                  {initials}
                </div>
              )}
              {!isGeneratingImage && (
                <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  {isUploading && !uploadingEmotion
                    ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    : <Camera className="w-5 h-5 text-white" />}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading || isGeneratingImage}
                className="text-xs text-emerald-600 hover:text-emerald-700 font-medium flex items-center gap-1 disabled:opacity-50"
              >
                <ImageIcon className="w-3 h-3" />
                {isUploading && !uploadingEmotion ? tx("t45") : avatarPreview ? tx("t46") : tx("t47")}
              </button>

              {persona?.id && (
                <>
                  <span className="text-slate-300 text-xs">|</span>
                  <button
                    type="button"
                    onClick={handleGenerateImage}
                    disabled={!canGenerateImage}
                    title={!persona?.id ? tx("t48") : tx("t49")}
                    className="text-xs text-violet-600 hover:text-violet-700 font-medium flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isGeneratingImage
                      ? <><Loader2 className="w-3 h-3 animate-spin" />{" "}{tx("t50")}</>
                      : <><Wand2 className="w-3 h-3" />{" "}{tx("t51")}</>}
                  </button>
                </>
              )}
            </div>

            {isGeneratingImage && (
              <p className="text-xs text-violet-500 animate-pulse">{tx("t52")}</p>
            )}

            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageSelect} />
            <input ref={expressionInputRef} type="file" accept="image/*" className="hidden" onChange={handleExpressionSelect} />
          </div>

          <div>
            <Label>{tx("t53")}</Label>
            <Input value={form.name} onChange={e => set("name", e.target.value)} placeholder={tx("t54")} className="mt-1" required />
          </div>
          <div>
            <Label>{tx("t55")}</Label>
            <AutoResizeTextarea value={form.description} onChange={e => set("description", e.target.value)} placeholder={tx("t56")} className="mt-1" />
          </div>
          <div>
            <Label>{tx("t57")}</Label>
            <AutoResizeTextarea value={form.greeting} onChange={e => set("greeting", e.target.value)} placeholder={tx("t58")} className="mt-1" />
          </div>
          <div>
            <Label>{tx("t59")}</Label>
            <AutoResizeTextarea value={form.background} onChange={e => set("background", e.target.value)} placeholder={tx("t60")} className="mt-1" />
          </div>
          <div>
            <Label>{tx("t61")}</Label>
            <Input value={form.traits} onChange={e => set("traits", e.target.value)} placeholder={tx("t62")} className="mt-1" />
          </div>
          <div>
            <Label>{tx("t63")}</Label>
            <Input value={form.communicationStyle} onChange={e => set("communicationStyle", e.target.value)} placeholder={tx("t64")} className="mt-1" />
          </div>
          <div>
            <Label>{tx("t65")}</Label>
            <Input value={form.speechStyle} onChange={e => set("speechStyle", e.target.value)} placeholder={tx("t66")} className="mt-1" />
          </div>
          <div>
            <Label>{tx("t67")}</Label>
            <Input value={form.tags} onChange={e => set("tags", e.target.value)} placeholder={tx("t68")} className="mt-1" />
          </div>

          {/* ── 표정 이미지 설정 ── */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex items-center bg-slate-50 hover:bg-slate-100 transition-colors">
              <button
                type="button"
                onClick={() => setShowExpressions(v => !v)}
                className="flex-1 flex items-center gap-2 px-4 py-3 text-left"
              >
                <Sparkles className="w-4 h-4 text-violet-500 flex-shrink-0" />
                <span className="text-sm font-medium text-slate-700">{tx("t69")}</span>
                {expressionCount > 0 && (
                  <span className="text-xs bg-violet-100 text-violet-600 px-1.5 py-0.5 rounded-full">{expressionCount}/10</span>
                )}
              </button>

              {persona?.id && (
                <button
                  type="button"
                  onClick={handleGenerateExpressions}
                  disabled={!canGenerateExpressions}
                  title={!avatarUrl ? tx("t70") : tx("t71")}
                  className="flex items-center gap-1 px-3 py-3 text-xs font-medium text-violet-600 hover:text-violet-700 disabled:opacity-40 disabled:cursor-not-allowed border-l border-slate-200 whitespace-nowrap"
                >
                  {isGeneratingExpressions
                    ? <><Loader2 className="w-3 h-3 animate-spin" />{expressionProgress ? `${expressionProgress.done}/${expressionProgress.total}` : tx("t50")}</>
                    : <><Wand2 className="w-3 h-3" />{tx("t72")}</>}
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowExpressions(v => !v)}
                className="px-3 py-3 border-l border-slate-200"
              >
                {showExpressions ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>
            </div>

            {showExpressions && (
              <div className="p-4 space-y-3">
                {isGeneratingExpressions && (
                  <div className="flex items-center gap-2 text-xs text-violet-600 bg-violet-50 px-3 py-2 rounded-lg">
                    <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
                    <span>{tx("t73")}</span>
                  </div>
                )}
                {!persona?.id && (
                  <p className="text-xs text-amber-600 bg-amber-50 px-3 py-2 rounded-lg">
                    {tx("t74")}
                  </p>
                )}
                {!avatarUrl && persona?.id && (
                  <p className="text-xs text-slate-500 bg-slate-50 px-3 py-2 rounded-lg">
                    {tx("t75")}
                  </p>
                )}
                <p className="text-xs text-slate-500">{tx("t76")}</p>
                <div className="grid grid-cols-5 gap-2">
                  {EXPRESSION_KEYS.map(({ key, label, emoji }) => {
                    const preview = expressionPreviews[key];
                    const isThisUploading = uploadingEmotion === key;
                    const isThisGenerating = generatingExpressionKey === key || (isGeneratingExpressions && !preview);
                    return (
                      <div
                        key={key}
                        onClick={() => !isThisUploading && !isGeneratingExpressions && !generatingExpressionKey && handleExpressionSlotClick(key)}
                        className="relative group cursor-pointer flex flex-col items-center gap-1"
                      >
                        <div className="relative w-full aspect-[3/4] rounded-lg overflow-hidden border-2 border-dashed border-slate-200 hover:border-violet-400 transition-colors bg-slate-50">
                          {preview ? (
                            <img src={preview} alt={label} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1">
                              <span className="text-lg">{emoji}</span>
                              <Plus className="w-3 h-3 text-slate-300" />
                            </div>
                          )}
                          {(isThisUploading || (isGeneratingExpressions && !preview)) && (
                            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            </div>
                          )}
                          {generatingExpressionKey === key && (
                            <div className="absolute inset-0 bg-violet-900/50 flex items-center justify-center">
                              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            </div>
                          )}
                          {preview && !isThisUploading && !isGeneratingExpressions && !generatingExpressionKey && (
                            <>
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                                <Camera className="w-3 h-3 text-white" />
                                {persona?.id && avatarUrl && (
                                  <button
                                    type="button"
                                    onClick={(ev) => handleRegenerateExpression(key, ev)}
                                    className="p-0.5 rounded hover:bg-white/20"
                                    title={tx("t77")}
                                  >
                                    <RefreshCw className="w-3 h-3 text-white" />
                                  </button>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={(ev) => handleRemoveExpression(key, ev)}
                                className="absolute top-0.5 right-0.5 w-4 h-4 bg-red-500 rounded-full text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 text-center leading-tight">{label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 pt-1">
            <Switch id="isPublic" checked={form.isPublic} onCheckedChange={v => set("isPublic", v)} />
            <Label htmlFor="isPublic" className="cursor-pointer">
              {form.isPublic
                ? <span className="text-emerald-600 flex items-center gap-1"><Globe className="w-3.5 h-3.5" />{tx("t78")}</span>
                : <span className="text-slate-500 flex items-center gap-1"><Lock className="w-3.5 h-3.5" />{tx("t79")}</span>}
            </Label>
          </div>
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>{tx("t80")}</Button>
            <Button type="submit" className="flex-1 bg-emerald-600 hover:bg-emerald-700" disabled={saveMutation.isPending || isUploading || isGeneratingImage || isGeneratingExpressions}>
              {saveMutation.isPending ? tx("t81") : persona ? tx("t82") : tx("t2")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
