import { personaXText as tx } from "@/lib/personaXText";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { useToast } from "@/hooks/use-toast";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n";
import type { ConversationLanguage } from "@shared/conversationLanguage";
import {
  X, Wand2, Pen, Sparkles, ChevronRight, Loader2,
  Check, Edit3, MapPin, Wind,
} from "lucide-react";

export interface PersonaScene {
  title: string;
  setting: string;
  mood: string;
  openingLine: string;
  genre: string;
}

type Tab = "template" | "custom" | "ai";

interface GenreTemplate {
  genre: string;
  label: string;
  tagline: string;
  imageUrl: string;
  setting: string;
  mood: string;
  openingLineTemplate: () => string;
}

const GENRE_TEMPLATES: GenreTemplate[] = [
  {
    genre: "로맨스",
    get label() { return tx("t83"); },
    get tagline() { return tx("t84"); },
    imageUrl: "https://images.unsplash.com/photo-1442512595331-e89e73853f31?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t85"); },
    get mood() { return tx("t86"); },
    openingLineTemplate: () => tx("t87"),
  },
  {
    genre: "판타지",
    get label() { return tx("t88"); },
    get tagline() { return tx("t89"); },
    imageUrl: "https://images.unsplash.com/photo-1448375240586-882707db888b?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t90"); },
    get mood() { return tx("t91"); },
    openingLineTemplate: () => tx("t92"),
  },
  {
    genre: "미스터리",
    get label() { return tx("t93"); },
    get tagline() { return tx("t94"); },
    imageUrl: "https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t95"); },
    get mood() { return tx("t96"); },
    openingLineTemplate: () => tx("t97"),
  },
  {
    genre: "SF",
    label: "SF",
    get tagline() { return tx("t98"); },
    imageUrl: "https://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t99"); },
    get mood() { return tx("t100"); },
    openingLineTemplate: () => tx("t101"),
  },
  {
    genre: "일상",
    get label() { return tx("t102"); },
    get tagline() { return tx("t103"); },
    imageUrl: "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t104"); },
    get mood() { return tx("t105"); },
    openingLineTemplate: () => tx("t106"),
  },
  {
    genre: "직장",
    get label() { return tx("t107"); },
    get tagline() { return tx("t108"); },
    imageUrl: "https://images.unsplash.com/photo-1497366216548-37526070297c?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t109"); },
    get mood() { return tx("t110"); },
    openingLineTemplate: () => tx("t111"),
  },
  {
    genre: "학교",
    get label() { return tx("t112"); },
    get tagline() { return tx("t113"); },
    imageUrl: "https://images.unsplash.com/photo-1580582932707-520aed937b7b?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t114"); },
    get mood() { return tx("t115"); },
    openingLineTemplate: () => tx("t116"),
  },
  {
    genre: "역사",
    get label() { return tx("t117"); },
    get tagline() { return tx("t118"); },
    imageUrl: "https://images.unsplash.com/photo-1464817739973-0128fe77aaa1?w=600&h=400&fit=crop&auto=format",
    get setting() { return tx("t119"); },
    get mood() { return tx("t120"); },
    openingLineTemplate: () => tx("t121"),
  },
];

interface Props {
  personaName: string;
  personaDescription?: string;
  language: ConversationLanguage;
  onConfirm: (scene: PersonaScene | null) => void;
  onClose: () => void;
}

export default function SceneSetupModal({ personaName, personaDescription, language, onConfirm, onClose }: Props) {
  useTranslation();
  const [tab, setTab] = useState<Tab>("template");
  const { toast } = useToast();

  const [selectedGenre, setSelectedGenre] = useState<string | null>(null);
  const [customText, setCustomText] = useState("");
  const [aiIdea, setAiIdea] = useState("");
  const [generatedScene, setGeneratedScene] = useState<PersonaScene | null>(null);
  const [editingScene, setEditingScene] = useState<PersonaScene | null>(null);

  const generateMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/persona-scenes/generate", {
        idea: aiIdea,
        personaName,
        personaDescription,
      }).then((r) => r.json()),
    onSuccess: (data: PersonaScene) => {
      setGeneratedScene(data);
      setEditingScene({ ...data });
    },
    onError: (err: any) => {
      toast({ title: tx("t122"), description: err.message, variant: "destructive" });
    },
  });

  const handleConfirm = () => {
    if (tab === "template") {
      if (!selectedGenre) {
        onConfirm(null);
        return;
      }
      const tmpl = GENRE_TEMPLATES.find((t) => t.genre === selectedGenre)!;
      onConfirm({
        title: tmpl.label,
        setting: tmpl.setting,
        mood: tmpl.mood,
        openingLine: tmpl.openingLineTemplate(),
        genre: tmpl.genre,
      });
    } else if (tab === "custom") {
      if (!customText.trim()) {
        onConfirm(null);
        return;
      }
      onConfirm({
        title: tx("t123"),
        setting: customText.trim(),
        mood: tx("t124"),
        openingLine: "",
        genre: "일상",
      });
    } else {
      if (!editingScene) {
        onConfirm(null);
        return;
      }
      onConfirm(editingScene);
    }
  };

  const tabs = [
    { key: "template" as Tab, label: tx("t125"), icon: <Sparkles className="w-3.5 h-3.5" /> },
    { key: "custom" as Tab, label: tx("t126"), icon: <Pen className="w-3.5 h-3.5" /> },
    { key: "ai" as Tab, label: tx("t127"), icon: <Wand2 className="w-3.5 h-3.5" /> },
  ];

  const selectedTmpl = selectedGenre ? GENRE_TEMPLATES.find((t) => t.genre === selectedGenre) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-lg max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-slate-100 flex-shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-800">{tx("t128")}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx("t129", { p0: personaName })}
            </p>
            <p data-testid="scene-chat-language" className="text-xs text-slate-500 mt-1">
              {tx("t130", { p0: SUPPORTED_LANGUAGES.find((supportedLanguage) => supportedLanguage.code === language)?.name })}
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-100 flex-shrink-0 px-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-xs font-medium transition-colors border-b-2 ${
                tab === t.key
                  ? "text-emerald-600 border-emerald-500"
                  : "text-slate-500 border-transparent hover:text-slate-700"
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {tab === "template" && (
            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-500">{tx("t131")}</p>

              {/* Image card grid */}
              <div className="grid grid-cols-2 gap-2.5">
                {GENRE_TEMPLATES.map((tmpl) => {
                  const isSelected = selectedGenre === tmpl.genre;
                  return (
                    <button
                      key={tmpl.genre}
                      onClick={() => setSelectedGenre(isSelected ? null : tmpl.genre)}
                      className={`relative rounded-xl overflow-hidden aspect-[4/3] transition-all duration-300 focus:outline-none ${
                        isSelected
                          ? "ring-[3px] ring-emerald-400 shadow-[0_0_16px_4px_rgba(52,211,153,0.45)]"
                          : "ring-1 ring-transparent hover:ring-slate-300 hover:shadow-md"
                      }`}
                    >
                      {/* Full-bleed background image */}
                      <div
                        className="absolute inset-0 bg-cover bg-center transition-transform duration-500 hover:scale-105"
                        style={{ backgroundImage: `url(${tmpl.imageUrl})` }}
                      />

                      {/* Gradient overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                      {/* Selected check badge */}
                      {isSelected && (
                        <div className="absolute top-2 right-2 w-6 h-6 bg-emerald-500 rounded-full flex items-center justify-center shadow-lg z-10">
                          <Check className="w-3.5 h-3.5 text-white" />
                        </div>
                      )}

                      {/* Bottom text overlay */}
                      <div className="absolute bottom-0 left-0 right-0 px-2.5 pb-2.5 pt-4 text-left z-10">
                        <p className="text-white text-xs font-bold leading-tight drop-shadow-md">{tmpl.label}</p>
                        <p className="text-white/75 text-[10px] leading-tight mt-0.5 drop-shadow">{tmpl.tagline}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Cinematic preview panel */}
              {selectedTmpl && (
                <div
                  className="relative rounded-xl overflow-hidden"
                  style={{ minHeight: "140px" }}
                >
                  {/* Background image */}
                  <div
                    className="absolute inset-0 bg-cover bg-center"
                    style={{ backgroundImage: `url(${selectedTmpl.imageUrl})` }}
                  />
                  {/* Dark overlay */}
                  <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px]" />

                  {/* Glass card content */}
                  <div className="relative z-10 p-3">
                    <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-xl p-3 space-y-2">
                      <p className="text-emerald-300 text-[10px] font-bold uppercase tracking-widest">{tx("t132", { p0: selectedTmpl.label })}</p>
                      <div className="flex items-start gap-2">
                        <MapPin className="w-3.5 h-3.5 text-white/60 mt-0.5 flex-shrink-0" />
                        <p className="text-white/90 text-xs leading-relaxed">{selectedTmpl.setting}</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <Wind className="w-3.5 h-3.5 text-white/60 mt-0.5 flex-shrink-0" />
                        <p className="text-white/80 text-xs">{tx("t133", { p0: selectedTmpl.mood })}</p>
                      </div>
                      <div className="flex items-start gap-2 pt-1 border-t border-white/15">
                        <span className="text-white/50 text-[10px] mt-0.5 flex-shrink-0 font-semibold uppercase">{tx("t134")}</span>
                        <p className="text-emerald-300 italic text-xs leading-relaxed">"{selectedTmpl.openingLineTemplate()}"</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "custom" && (
            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-500">{tx("t135")}</p>
              <AutoResizeTextarea
                value={customText}
                onChange={(e) => setCustomText(e.target.value.slice(0, 1000))}
                placeholder={tx("t136", { p0: personaName })}
                maxLength={1000}
                className="text-sm"
              />
              <p className="text-[11px] text-slate-400">{tx("t137", { p0: customText.length })}</p>
            </div>
          )}

          {tab === "ai" && (
            <div className="p-4 space-y-3">
              {!generatedScene ? (
                <>
                  <p className="text-xs text-slate-500">{tx("t138")}</p>
                  <AutoResizeTextarea
                    value={aiIdea}
                    onChange={(e) => setAiIdea(e.target.value)}
                    placeholder={tx("t139")}
                    className="text-sm"
                    disabled={generateMutation.isPending}
                  />
                  <Button
                    onClick={() => generateMutation.mutate()}
                    disabled={!aiIdea.trim() || generateMutation.isPending}
                    className="w-full gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {generateMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {tx("t140")}
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-4 h-4" />
                        {tx("t141")}
                      </>
                    )}
                  </Button>

                  {generateMutation.isPending && (
                    <div className="space-y-2 animate-pulse">
                      <div className="h-3 bg-slate-100 rounded-full w-3/4" />
                      <div className="h-3 bg-slate-100 rounded-full w-full" />
                      <div className="h-3 bg-slate-100 rounded-full w-5/6" />
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-800">{tx("t142")}</h3>
                    <button
                      onClick={() => { setGeneratedScene(null); setEditingScene(null); }}
                      className="text-xs text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" />{tx("t143")}
                    </button>
                  </div>

                  {editingScene && (
                    <div className="space-y-3">
                      <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                        <div>
                          <label className="text-[10px] font-semibold text-slate-400 uppercase">{tx("t144")}</label>
                          <input
                            value={editingScene.title}
                            onChange={(e) => setEditingScene({ ...editingScene, title: e.target.value })}
                            className="mt-0.5 w-full text-sm text-slate-800 bg-transparent border-b border-slate-200 focus:border-emerald-400 outline-none py-1"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-400 uppercase">{tx("t145")}</label>
                          <AutoResizeTextarea
                            value={editingScene.setting}
                            onChange={(e) => setEditingScene({ ...editingScene, setting: e.target.value })}
                            className="mt-0.5 w-full text-sm text-slate-700 bg-transparent border-0 border-b border-slate-200 focus:border-emerald-400 rounded-none shadow-none focus-visible:ring-0 outline-none py-1 leading-relaxed"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-400 uppercase">{tx("t146")}</label>
                          <input
                            value={editingScene.mood}
                            onChange={(e) => setEditingScene({ ...editingScene, mood: e.target.value })}
                            className="mt-0.5 w-full text-sm text-slate-700 bg-transparent border-b border-slate-200 focus:border-emerald-400 outline-none py-1"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-slate-400 uppercase">{tx("t147", { p0: personaName })}</label>
                          <AutoResizeTextarea
                            value={editingScene.openingLine}
                            onChange={(e) => setEditingScene({ ...editingScene, openingLine: e.target.value })}
                            className="mt-0.5 w-full text-sm text-emerald-700 italic bg-transparent border-0 border-b border-slate-200 focus:border-emerald-400 rounded-none shadow-none focus-visible:ring-0 outline-none py-1 leading-relaxed"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-4 border-t border-slate-100 flex gap-2 flex-shrink-0">
          <Button
            variant="outline"
            className="flex-1 text-slate-600"
            onClick={() => onConfirm(null)}
          >
            {tx("t148")}
          </Button>
          <Button
            className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            onClick={handleConfirm}
            disabled={
              (tab === "ai" && !editingScene) ||
              (tab === "ai" && generateMutation.isPending)
            }
          >
            {tx("t149")}
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
