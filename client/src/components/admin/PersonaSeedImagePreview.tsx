import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export function PersonaSeedImagePreview({ url, registered, version }: {
  url: string; registered: boolean; version?: number;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  return <figure className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3" data-testid="preview-seed-image">
    <figcaption className="mb-2 text-xs font-semibold text-slate-800">
      {registered
        ? t("admin.contentManagement.persona.avatarPanels.seedRegisteredCaption", { version })
        : t("admin.contentManagement.persona.avatarPanels.seedUnregisteredCaption")}
    </figcaption>
    {failed ? <div className="space-y-2 text-xs text-red-700">
      <p role="alert">{t("admin.contentManagement.persona.avatarPanels.seedLoadFailed")}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>{t("admin.contentManagement.persona.avatarPanels.reloadImage")}</Button>
    </div> : <img
      src={attempt ? `${url}${url.includes("?") ? "&" : "?"}previewRefresh=${attempt}` : url}
      alt={registered
        ? t("admin.contentManagement.persona.avatarPanels.seedRegisteredAlt")
        : t("admin.contentManagement.persona.avatarPanels.seedUnregisteredAlt")}
      className="max-h-64 max-w-full rounded border border-slate-200 bg-white object-contain"
      onError={() => setFailed(true)}
    />}
    <p className="mt-2 text-xs text-slate-600">{registered
      ? t("admin.contentManagement.persona.avatarPanels.seedRegisteredHint")
      : t("admin.contentManagement.persona.avatarPanels.seedUnregisteredHint")}</p>
  </figure>;
}
