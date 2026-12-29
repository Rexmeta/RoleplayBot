import { personaXText as tx, genreLabel } from "@/lib/personaXText";
import { useTranslation } from "react-i18next";
import { useState, useEffect } from "react";
import { useLocation, useParams } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import PersonaLayout from "@/components/PersonaLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  ChevronLeft, ChevronRight, Wand2, Loader2, Plus, X,
  MapPin, Wind, MessageSquare, Globe, Lock, Sparkles, Check
} from "lucide-react";

const GENRES = ["로맨스", "판타지", "미스터리", "SF", "일상", "직장", "학교", "역사"];

interface SceneFormData {
  title: string;
  description: string;
  genre: string;
  setting: string;
  mood: string;
  openingLine: string;
  tags: string[];
  isPublic: boolean;
}

const defaultForm: SceneFormData = {
  title: "",
  description: "",
  genre: "일상",
  setting: "",
  mood: "",
  openingLine: "",
  tags: [],
  isPublic: false,
};

export default function PersonaSceneCreatePage() {
  useTranslation();
  const [, navigate] = useLocation();
  const params = useParams<{ id?: string }>();
  const editId = params.id || null;
  const isEditMode = !!editId;
  const { toast } = useToast();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<SceneFormData>(defaultForm);
  const [tagInput, setTagInput] = useState("");
  const [aiIdea, setAiIdea] = useState("");
  const [showAiGenerator, setShowAiGenerator] = useState(false);
  const [formInitialized, setFormInitialized] = useState(!isEditMode);

  const totalSteps = 3;

  const { data: existingScene } = useQuery({
    queryKey: ["/api/persona-user-scenes", editId],
    queryFn: () => apiRequest("GET", `/api/persona-user-scenes/${editId}`).then(r => r.json()),
    enabled: isEditMode && !!editId,
  });

  useEffect(() => {
    if (existingScene && !formInitialized) {
      setForm({
        title: existingScene.title || "",
        description: existingScene.description || "",
        genre: existingScene.genre || tx("t102"),
        setting: existingScene.setting || "",
        mood: existingScene.mood || "",
        openingLine: existingScene.openingLine || "",
        tags: existingScene.tags || [],
        isPublic: existingScene.isPublic || false,
      });
      setFormInitialized(true);
    }
  }, [existingScene, formInitialized]);

  const payload = {
    title: form.title,
    description: form.description,
    genre: form.genre,
    setting: form.setting,
    mood: form.mood,
    openingLine: form.openingLine,
    tags: form.tags,
    isPublic: form.isPublic,
  };

  const createMutation = useMutation({
    mutationFn: () =>
      isEditMode
        ? apiRequest("PATCH", `/api/persona-user-scenes/${editId}`, payload).then(r => r.json())
        : apiRequest("POST", "/api/persona-user-scenes", payload).then(r => r.json()),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/persona-user-scenes"] });
      toast({ title: isEditMode ? tx("t336") : tx("t337") });
      navigate(`/persona/scene/${isEditMode ? editId : data.id}`);
    },
    onError: (err: any) => {
      toast({ title: isEditMode ? tx("t338") : tx("t339"), description: err.message, variant: "destructive" });
    },
  });

  const aiGenerateMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/persona-user-scenes/generate", {
        idea: aiIdea,
        personaName: tx("t6"),
      }).then(r => r.json()),
    onSuccess: (data) => {
      setForm(prev => ({
        ...prev,
        title: data.title || prev.title,
        setting: data.setting || prev.setting,
        mood: data.mood || prev.mood,
        openingLine: data.openingLine || prev.openingLine,
        genre: data.genre || prev.genre,
      }));
      setShowAiGenerator(false);
      toast({ title: tx("t340"), description: tx("t341") });
    },
    onError: (err: any) => {
      toast({ title: tx("t342"), description: err.message, variant: "destructive" });
    },
  });

  const update = (field: keyof SceneFormData, value: any) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const addTag = () => {
    const trimmed = tagInput.trim().replace(/^#/, "");
    if (!trimmed || form.tags.includes(trimmed) || form.tags.length >= 10) return;
    update("tags", [...form.tags, trimmed]);
    setTagInput("");
  };

  const removeTag = (tag: string) => {
    update("tags", form.tags.filter(t => t !== tag));
  };

  const canProceed = () => {
    if (step === 1) return form.title.trim().length > 0;
    if (step === 2) return true;
    return true;
  };

  const handleNext = () => {
    if (step < totalSteps) setStep(step + 1);
    else createMutation.mutate();
  };

  const stepLabels = [tx("k_basic"), tx("k_sceneSetup"), tx("k_tagsPublic")];

  return (
    <PersonaLayout>
      <div className="max-w-2xl mx-auto w-full px-4 sm:px-6 py-6">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <button
            onClick={() => step > 1 ? setStep(step - 1) : navigate("/persona/scenes")}
            className="p-2 rounded-xl hover:bg-slate-100 transition-colors text-slate-600"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-slate-900">{isEditMode ? tx("t343") : tx("t5")}</h1>
            <p className="text-sm text-slate-500">{isEditMode ? tx("t344") : tx("t345")}</p>
          </div>
        </div>

        {/* Step indicator */}
        <div className="flex items-center gap-2 mb-8">
          {stepLabels.map((label, i) => {
            const n = i + 1;
            const isActive = n === step;
            const isDone = n < step;
            return (
              <div key={n} className="flex items-center gap-2 flex-1">
                <div className={`flex items-center gap-1.5 ${isActive ? "text-emerald-600" : isDone ? "text-emerald-500" : "text-slate-400"}`}>
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                    isActive ? "bg-emerald-600 text-white" : isDone ? "bg-emerald-100 text-emerald-600" : "bg-slate-100 text-slate-500"
                  }`}>
                    {isDone ? <Check className="w-3.5 h-3.5" /> : n}
                  </div>
                  <span className="text-xs font-medium hidden sm:block">{label}</span>
                </div>
                {i < stepLabels.length - 1 && (
                  <div className={`flex-1 h-0.5 rounded-full ${n < step ? "bg-emerald-300" : "bg-slate-200"}`} />
                )}
              </div>
            );
          })}
        </div>

        {/* AI Generator Panel */}
        {showAiGenerator && (
          <div className="mb-6 bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-semibold text-emerald-800">{tx("t346")}</h3>
              </div>
              <button onClick={() => setShowAiGenerator(false)} className="p-1 rounded-lg hover:bg-white/50 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <AutoResizeTextarea
              value={aiIdea}
              onChange={e => setAiIdea(e.target.value)}
              placeholder={tx("t347")}
              className="text-sm bg-white border-emerald-200 focus:border-emerald-400 mb-3"
              disabled={aiGenerateMutation.isPending}
            />
            <Button
              onClick={() => aiGenerateMutation.mutate()}
              disabled={!aiIdea.trim() || aiGenerateMutation.isPending}
              className="w-full bg-emerald-600 hover:bg-emerald-700 gap-2"
            >
              {aiGenerateMutation.isPending ? (
                <><Loader2 className="w-4 h-4 animate-spin" />{tx("t348")}</>
              ) : (
                <><Sparkles className="w-4 h-4" />{tx("t349")}</>
              )}
            </Button>
          </div>
        )}

        {/* Form Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">

          {/* Step 1: 기본 정보 */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold text-slate-800">{tx("t285")}</h2>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAiGenerator(!showAiGenerator)}
                  className="gap-1.5 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  {tx("t350")}
                </Button>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">{tx("t351")}{" "}<span className="text-red-500">*</span></label>
                <Input
                  value={form.title}
                  onChange={e => update("title", e.target.value)}
                  placeholder={tx("t352")}
                  maxLength={100}
                />
                <p className="text-[11px] text-slate-400 mt-1">{tx("t353", { p0: form.title.length })}</p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">{tx("t354")}</label>
                <AutoResizeTextarea
                  value={form.description}
                  onChange={e => update("description", e.target.value)}
                  placeholder={tx("t355")}
                  maxLength={500}
                  className="text-sm"
                />
                <p className="text-[11px] text-slate-400 mt-1">{tx("t356", { p0: form.description.length })}</p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">{tx("t357")}</label>
                <div className="flex flex-wrap gap-2">
                  {GENRES.map(g => (
                    <button
                      key={g}
                      onClick={() => update("genre", g)}
                      className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                        form.genre === g
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-white text-slate-600 border-slate-200 hover:border-emerald-300 hover:text-emerald-700"
                      }`}
                    >
                      {genreLabel(g)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Step 2: 장면 설정 */}
          {step === 2 && (
            <div className="space-y-5">
              <h2 className="text-base font-bold text-slate-800 mb-2">{tx("t128")}</h2>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />{tx("t358")}
                </label>
                <AutoResizeTextarea
                  value={form.setting}
                  onChange={e => update("setting", e.target.value)}
                  placeholder={tx("t359")}
                  maxLength={1000}
                  className="text-sm"
                />
                <p className="text-[11px] text-slate-400 mt-1">{tx("t137", { p0: form.setting.length })}</p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Wind className="w-3.5 h-3.5 text-slate-400" />{tx("t146")}
                </label>
                <Input
                  value={form.mood}
                  onChange={e => update("mood", e.target.value)}
                  placeholder={tx("t360")}
                  maxLength={100}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-slate-400" />{tx("t361")}
                </label>
                <AutoResizeTextarea
                  value={form.openingLine}
                  onChange={e => update("openingLine", e.target.value)}
                  placeholder={tx("t362")}
                  maxLength={500}
                  className="text-sm"
                />
                <p className="text-[11px] text-slate-400 mt-1">{tx("t356", { p0: form.openingLine.length })}</p>
              </div>
            </div>
          )}

          {/* Step 3: 태그 & 공개 */}
          {step === 3 && (
            <div className="space-y-5">
              <h2 className="text-base font-bold text-slate-800 mb-2">{tx("t363")}</h2>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">{tx("t67")}</label>
                <div className="flex gap-2 mb-2">
                  <Input
                    value={tagInput}
                    onChange={e => setTagInput(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addTag(); }}}
                    placeholder={tx("t364")}
                    maxLength={30}
                    className="flex-1"
                  />
                  <Button variant="outline" onClick={addTag} size="icon" className="flex-shrink-0">
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
                {form.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {form.tags.map(tag => (
                      <span key={tag} className="flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-full text-sm">
                        #{tag}
                        <button onClick={() => removeTag(tag)} className="hover:text-red-500">
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-slate-400 mt-1">{tx("t365", { p0: form.tags.length })}</p>
              </div>

              <div className="border border-slate-200 rounded-xl p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {form.isPublic ? (
                      <div className="w-9 h-9 rounded-xl bg-emerald-100 flex items-center justify-center">
                        <Globe className="w-5 h-5 text-emerald-600" />
                      </div>
                    ) : (
                      <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center">
                        <Lock className="w-5 h-5 text-slate-500" />
                      </div>
                    )}
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        {form.isPublic ? tx("t261") : tx("t262")}
                      </p>
                      <p className="text-xs text-slate-500">
                        {form.isPublic ? tx("t366") : tx("t367")}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => update("isPublic", !form.isPublic)}
                    className={`w-12 h-6 rounded-full transition-colors relative ${form.isPublic ? "bg-emerald-600" : "bg-slate-200"}`}
                  >
                    <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.isPublic ? "translate-x-6" : "translate-x-0.5"}`} />
                  </button>
                </div>
              </div>

              {/* Preview */}
              {(form.title || form.setting) && (
                <div className="bg-slate-50 rounded-xl p-4 space-y-3">
                  <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{tx("t368")}</h4>
                  {form.title && <p className="font-bold text-slate-800">{form.title}</p>}
                  {form.genre && <Badge className="bg-emerald-100 text-emerald-700 text-[10px]">{genreLabel(form.genre)}</Badge>}
                  {form.setting && (
                    <p className="text-sm text-slate-600 leading-relaxed line-clamp-3">{form.setting}</p>
                  )}
                  {form.mood && (
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <Wind className="w-3 h-3" />{form.mood}
                    </p>
                  )}
                  {form.openingLine && (
                    <p className="text-sm text-emerald-700 italic">"{form.openingLine}"</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Navigation buttons */}
        <div className="flex gap-3 mt-6">
          {step > 1 && (
            <Button
              variant="outline"
              onClick={() => setStep(step - 1)}
              className="flex-1"
            >
              <ChevronLeft className="w-4 h-4 mr-1" />{tx("t296")}
            </Button>
          )}
          <Button
            onClick={handleNext}
            disabled={!canProceed() || createMutation.isPending}
            className="flex-1 bg-emerald-600 hover:bg-emerald-700"
          >
            {createMutation.isPending ? (
              <><Loader2 className="w-4 h-4 animate-spin mr-1" />{tx("t81")}</>
            ) : step === totalSteps ? (
              <>{tx("t369")}{" "}<Check className="w-4 h-4 ml-1" /></>
            ) : (
              <>{tx("t297")}{" "}<ChevronRight className="w-4 h-4 ml-1" /></>
            )}
          </Button>
        </div>
      </div>
    </PersonaLayout>
  );
}
