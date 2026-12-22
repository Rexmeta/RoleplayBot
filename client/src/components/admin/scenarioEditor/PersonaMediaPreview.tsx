import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ImageOff, UserRound } from "lucide-react";
import { toMediaUrl } from "@/lib/mediaUrl";
import { cn } from "@/lib/utils";
import { personaLiveAvatarSchema, type PersonaLiveAvatar } from "@shared/avatar/personaAvatar";

export type ScenarioPersonaMedia = {
  id: string;
  mbti: string;
  images?: {
    base?: string;
    male?: { expressions?: Record<string, string> };
    female?: { expressions?: Record<string, string> };
  } | null;
  avatarMode?: "image" | "video" | "live" | null;
  liveAvatar?: PersonaLiveAvatar | null;
  videos?: { enabled?: boolean } | null;
};

export interface PersonaMediaPreviewProps {
  persona?: ScenarioPersonaMedia;
  gender?: "male" | "female";
  compact?: boolean;
  className?: string;
}

function resolveImageRef(persona: ScenarioPersonaMedia, gender?: "male" | "female"): string {
  const images = persona.images;
  if (!images) return "";
  if (images.base) return images.base;
  if (!gender) return "";
  const expr = images[gender]?.expressions;
  return expr?.["중립"] || expr?.neutral || "";
}

function Thumb({ sources, alt, size }: { sources: string[]; alt: string; size: string }) {
  const { t } = useTranslation();
  const [sourceIndex, setSourceIndex] = useState(0);
  const src = sources[sourceIndex];
  if (!src) {
    const label = sources.length
      ? t("admin.contentManagement.personaMedia.loadFailed")
      : t("admin.contentManagement.personaMedia.noImage");
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={cn(size, "inline-flex shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 text-slate-400")}
      >
        <ImageOff className="h-3.5 w-3.5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setSourceIndex(sourceIndex + 1)}
      className={cn(size, "shrink-0 rounded-md border border-slate-200 bg-slate-100 object-cover object-top")}
    />
  );
}

export function PersonaPortrait({ persona, image, gender, alt, size }: {
  persona?: ScenarioPersonaMedia;
  image?: string;
  gender?: "male" | "female";
  alt: string;
  size: string;
}) {
  const sources = Array.from(new Set([
    toMediaUrl(image?.trim()),
    toMediaUrl(persona && resolveImageRef(persona, gender)),
  ].filter(Boolean)));
  return <Thumb key={JSON.stringify(sources)} sources={sources} alt={alt} size={size} />;
}

export function PersonaMediaPreview({ persona, gender, compact = false, className }: PersonaMediaPreviewProps) {
  const { t } = useTranslation();
  const size = compact ? "h-7 w-7" : "h-10 w-10";

  if (!persona) {
    return (
      <span className={cn("inline-flex items-center gap-2 text-xs text-slate-500", className)}>
        <span
          role="img"
          aria-label={t("admin.contentManagement.personaMedia.notSelected")}
          className={cn(size, "inline-flex shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 text-slate-400")}
        >
          <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        {!compact && <span>{t("admin.contentManagement.personaMedia.notSelected")}</span>}
      </span>
    );
  }

  const mode = persona.avatarMode ?? (persona.videos?.enabled ? "video" : "image");
  const hasLiveReference = mode === "live" && personaLiveAvatarSchema.safeParse(persona.liveAvatar).success;
  const alt = `${persona.mbti || persona.id} ${t("admin.contentManagement.personaMedia.baseImage")}`;

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <PersonaPortrait persona={persona} gender={gender} alt={alt} size={size} />
      {mode === "live" ? (
        hasLiveReference
          ? <span className="se-chip is-info" title={t("admin.contentManagement.personaMedia.liveTitle")}>{t("admin.contentManagement.personaMedia.liveConfigured")}</span>
          : <span className="se-chip is-warn" title={t("admin.contentManagement.personaMedia.liveMissingTitle")}>{t("admin.contentManagement.personaMedia.liveMissing")}</span>
      ) : mode === "video" ? (
        <span className="se-chip" title={t("admin.contentManagement.personaMedia.configuredMode")}>{t("admin.contentManagement.personaMedia.videoAvatar")}</span>
      ) : mode === "image" ? (
        !compact && <span className="se-chip" title={t("admin.contentManagement.personaMedia.configuredMode")}>{t("admin.contentManagement.personaMedia.imageAvatar")}</span>
      ) : null}
    </span>
  );
}

export default PersonaMediaPreview;
