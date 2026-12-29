import { personaXText as tx, genreLabel } from "@/lib/personaXText";
import { useTranslation } from "react-i18next";
import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import PersonaLayout from "@/components/PersonaLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  Search, Plus, Globe, User, Compass, MapPin, Wind,
  Pencil, Trash2, Play, Loader2, MessageSquare
} from "lucide-react";

interface PersonaUserScene {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  setting: string;
  mood: string;
  openingLine: string;
  genre: string;
  tags: string[];
  isPublic: boolean;
  useCount: number;
  createdAt: string;
}

const GENRES = ["전체", "직장/현실", "로맨스", "판타지", "SF", "미스터리", "일상", "학교", "역사"];

const SCENE_IMAGE_MAP: Record<string, string> = {
  "sample-scene-rainy-cafe": "/scenes/rainy-cafe.png",
  "sample-scene-midnight-store": "/scenes/midnight-store.png",
  "sample-scene-magic-library": "/scenes/magic-library.png",
  "sample-scene-space-observatory": "/scenes/space-observatory.png",
  "sample-scene-detective-office": "/scenes/detective-office.png",
  "sample-scene-hangang-night": "/scenes/hangang-night.png",
  "sample-scene-snowy-lodge": "/scenes/snowy-lodge.png",
  "sample-scene-deep-sea-lab": "/scenes/deep-sea-lab.png",
  "sample-scene-jazz-bar": "/scenes/jazz-bar.png",
  "sample-scene-ruined-kingdom": "/scenes/ruined-kingdom.png",
  "sample-scene-ai-interview": "/objects?key=scenes/ai-interview.png",
  "sample-scene-automation-notice": "/objects?key=scenes/automation-notice.png",
  "sample-scene-ai-colleague-first-day": "/objects?key=scenes/ai-colleague-first-day.png",
  "sample-scene-hr-chatbot-booth": "/objects?key=scenes/hr-chatbot-booth.png",
  "sample-scene-ai-performance-review": "/objects?key=scenes/ai-performance-review.png",
  "sample-scene-reskilling-first-day": "/objects?key=scenes/reskilling-first-day.png",
  "sample-scene-team-disbandment-eve": "/objects?key=scenes/team-disbandment-eve.png",
  "sample-scene-anti-ai-union-meeting": "/objects?key=scenes/anti-ai-union-meeting.png",
  "sample-scene-ai-onboarding": "/objects?key=scenes/ai-onboarding.png",
  "sample-scene-career-counseling": "/objects?key=scenes/career-counseling.png",
};

const GENRE_IMAGE_MAP: Record<string, string> = {
  "로맨스": "https://images.unsplash.com/photo-1442512595331-e89e73853f31?w=600&h=400&fit=crop&auto=format",
  "판타지": "https://images.unsplash.com/photo-1448375240586-882707db888b?w=600&h=400&fit=crop&auto=format",
  "미스터리": "https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=600&h=400&fit=crop&auto=format",
  "SF": "https://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=600&h=400&fit=crop&auto=format",
  "일상": "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=600&h=400&fit=crop&auto=format",
  "직장": "https://images.unsplash.com/photo-1497366216548-37526070297c?w=600&h=400&fit=crop&auto=format",
  "학교": "https://images.unsplash.com/photo-1580582932707-520aed937b7b?w=600&h=400&fit=crop&auto=format",
  "역사": "https://images.unsplash.com/photo-1464817739973-0128fe77aaa1?w=600&h=400&fit=crop&auto=format",
};
const DEFAULT_SCENE_IMAGE = "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=600&h=400&fit=crop&auto=format";

function getSceneImage(scene: PersonaUserScene): string {
  if (SCENE_IMAGE_MAP[scene.id]) return SCENE_IMAGE_MAP[scene.id];
  const genreKey = Object.keys(GENRE_IMAGE_MAP).find(k => scene.genre.includes(k));
  return genreKey ? GENRE_IMAGE_MAP[genreKey] : DEFAULT_SCENE_IMAGE;
}

function getSceneImageFallback(src: string): string | undefined {
  if (src.startsWith("/objects?key=scenes/")) {
    const key = src.replace("/objects?key=", "/");
    return key;
  }
  return undefined;
}

type SceneTab = "all" | "mine";

export default function PersonaScenesPage() {
  useTranslation();
  const { user } = useAuth();
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const urlParams = new URLSearchParams(window.location.search);
  const tabFromUrl = urlParams.get("tab") as SceneTab | null;

  const [activeTab, setActiveTab] = useState<SceneTab>(tabFromUrl || "all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [genreFilter, setGenreFilter] = useState("전체");
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  useEffect(() => {
    if (tabFromUrl && ["all", "mine"].includes(tabFromUrl)) {
      setActiveTab(tabFromUrl);
    }
  }, [tabFromUrl]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const { data: publicScenes = [], isLoading: loadingPublic } = useQuery<PersonaUserScene[]>({
    queryKey: ["/api/persona-user-scenes", genreFilter, tagFilter, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams();
      if (genreFilter !== tx("t254")) params.set("genre", genreFilter);
      if (tagFilter) params.set("tag", tagFilter);
      if (debouncedSearch) params.set("search", debouncedSearch);
      return apiRequest("GET", `/api/persona-user-scenes?${params}`).then(r => r.json());
    },
  });

  const popularTags = (() => {
    const freq: Record<string, number> = {};
    for (const scene of publicScenes) {
      for (const tag of scene.tags || []) {
        freq[tag] = (freq[tag] || 0) + 1;
      }
    }
    return Object.entries(freq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([tag]) => tag);
  })();

  const allTagsForFilter = tagFilter && !popularTags.includes(tagFilter)
    ? [tagFilter, ...popularTags]
    : popularTags;

  const { data: myScenes = [], isLoading: loadingMine } = useQuery<PersonaUserScene[]>({
    queryKey: ["/api/persona-user-scenes", "mine", debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams({ mine: "true" });
      if (debouncedSearch) params.set("search", debouncedSearch);
      return apiRequest("GET", `/api/persona-user-scenes?${params}`).then(r => r.json());
    },
    enabled: activeTab === "mine",
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/persona-user-scenes/${id}`).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/persona-user-scenes"] });
      toast({ title: tx("t370") });
    },
    onError: (err: any) => {
      toast({ title: tx("t371"), description: err.message, variant: "destructive" });
    },
  });

  const isLoading = activeTab === "all" ? loadingPublic : loadingMine;
  const scenes = activeTab === "all" ? publicScenes : myScenes;

  return (
    <PersonaLayout>
      <div className="max-w-6xl mx-auto w-full px-3 sm:px-6 py-6 space-y-6">

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{tx("t381")}</h1>
            <p className="text-slate-500 text-sm mt-0.5">{tx("t382")}</p>
          </div>
          <Link href="/persona/scene/create">
            <Button className="bg-emerald-600 hover:bg-emerald-700 gap-2 whitespace-nowrap">
              <Plus className="w-4 h-4" />
              {tx("t5")}
            </Button>
          </Link>
        </div>

        {/* Search + Tabs */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={tx("t383")}
              className="pl-10 bg-white"
            />
          </div>
          <div className="flex gap-1 bg-white rounded-xl border border-slate-200 p-1">
            <button
              onClick={() => setActiveTab("all")}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === "all" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"}`}
            >
              <Compass className="w-3.5 h-3.5" />{tx("t254")}
            </button>
            <button
              onClick={() => setActiveTab("mine")}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeTab === "mine" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"}`}
            >
              <User className="w-3.5 h-3.5" />{tx("t384")}
            </button>
          </div>
        </div>

        {/* Genre filter */}
        {activeTab === "all" && (
          <div className="space-y-3">
            <div className="flex gap-2 flex-wrap">
              {GENRES.map(g => (
                <button
                  key={g}
                  onClick={() => setGenreFilter(g)}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                    genreFilter === g
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white text-slate-600 border-slate-200 hover:border-emerald-300"
                  }`}
                >
                  {genreLabel(g)}
                </button>
              ))}
            </div>
            {allTagsForFilter.length > 0 && (
              <div className="flex gap-2 flex-wrap items-center">
                <span className="text-xs text-slate-400 mr-1">{tx("t67")}</span>
                {allTagsForFilter.map(tag => (
                  <button
                    key={tag}
                    onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                    className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                      tagFilter === tag
                        ? "bg-violet-600 text-white border-violet-600"
                        : "bg-white text-slate-500 border-slate-200 hover:border-violet-300"
                    }`}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Content */}
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
          </div>
        ) : scenes.length === 0 ? (
          <div className="text-center py-16">
            <Compass className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            {activeTab === "mine" ? (
              <>
                <p className="text-slate-500 mb-4">{tx("t385")}</p>
                <Link href="/persona/scene/create">
                  <Button className="bg-emerald-600 hover:bg-emerald-700 gap-2">
                    <Plus className="w-4 h-4" />{tx("t386")}
                  </Button>
                </Link>
              </>
            ) : (
              <p className="text-slate-500">{searchQuery ? tx("t306") : tx("t387")}</p>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {scenes.map(scene => (
              <SceneCard
                key={scene.id}
                scene={scene}
                isMine={scene.creatorId === user?.id}
                onDelete={() => {
                  if (confirm(tx("t375"))) {
                    deleteMutation.mutate(scene.id);
                  }
                }}
              />
            ))}
          </div>
        )}
      </div>
    </PersonaLayout>
  );
}

function SceneCard({ scene, isMine, onDelete }: {
  scene: PersonaUserScene;
  isMine: boolean;
  onDelete: () => void;
}) {
  useTranslation();
  return (
    <Link href={`/persona/scene/${scene.id}`}>
      <div className="group bg-white rounded-2xl border border-slate-200 overflow-hidden hover:border-emerald-300 hover:shadow-md transition-all cursor-pointer h-full flex flex-col">
        {/* 장르별 이미지 헤더 */}
        <div className="relative h-36 overflow-hidden flex-shrink-0">
          <img
            src={getSceneImage(scene)}
            alt={scene.genre}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            onError={(e) => {
              const fallback = getSceneImageFallback((e.target as HTMLImageElement).src);
              if (fallback) (e.target as HTMLImageElement).src = fallback;
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
          <div className="absolute bottom-2 left-3 right-3 flex items-end justify-between">
            <Badge className="bg-emerald-500/90 text-white text-[10px] font-medium backdrop-blur-sm">{genreLabel(scene.genre)}</Badge>
            {!scene.isPublic && (
              <Badge variant="outline" className="text-[10px] text-white/80 border-white/30 bg-black/30 backdrop-blur-sm">{tx("t262")}</Badge>
            )}
          </div>
        </div>
        <div className="p-4 flex-1">
          {isMine && (
            <div className="flex items-center justify-end gap-1 mb-2" onClick={e => e.preventDefault()}>
              <Link href={`/persona/scene/${scene.id}/edit`}>
                <button
                  className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors"
                  title={tx("t236")}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </Link>
              <button
                onClick={onDelete}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                title={tx("t237")}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <h3 className="font-bold text-slate-800 text-sm mb-1.5 line-clamp-2 group-hover:text-emerald-700 transition-colors">
            {scene.title}
          </h3>

          {scene.setting && (
            <div className="flex items-start gap-1.5 text-xs text-slate-500 mb-2">
              <MapPin className="w-3 h-3 mt-0.5 flex-shrink-0 text-slate-400" />
              <p className="line-clamp-2 leading-relaxed">{scene.setting}</p>
            </div>
          )}

          {scene.mood && (
            <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-2">
              <Wind className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{scene.mood}</span>
            </div>
          )}

          {scene.tags && scene.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {scene.tags.slice(0, 3).map(tag => (
                <span key={tag} className="text-[10px] bg-slate-50 text-slate-500 px-1.5 py-0.5 rounded-full">#{tag}</span>
              ))}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-1 text-xs text-slate-400">
            <MessageSquare className="w-3 h-3" />
            <span>{tx("t376", { p0: scene.useCount })}</span>
          </div>
          <div className="flex items-center gap-1 text-xs font-medium text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity">
            <Play className="w-3 h-3" />
            {tx("t149")}
          </div>
        </div>
      </div>
    </Link>
  );
}
