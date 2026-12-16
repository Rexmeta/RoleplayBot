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
      {registered ? t("admin.personaSeed.preview.registeredCaption", { version }) : t("admin.personaSeed.preview.unregisteredCaption")}
    </figcaption>
    {failed ? <div className="space-y-2 text-xs text-red-700">
      <p role="alert">{t("admin.personaSeed.preview.loadFailed")}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>{t("admin.personaSeed.preview.reload")}</Button>
    </div> : <img
      src={attempt ? `${url}${url.includes("?") ? "&" : "?"}previewRefresh=${attempt}` : url}
      alt={t(registered ? "admin.personaSeed.preview.registeredAlt" : "admin.personaSeed.preview.unregisteredAlt")}
      className="max-h-64 max-w-full rounded border border-slate-200 bg-white object-contain"
      onError={() => setFailed(true)}
    />}
    <p className="mt-2 text-xs text-slate-600">{registered
      ? t("admin.personaSeed.preview.registeredDescription", { version })
      : t("admin.personaSeed.preview.unregisteredDescription")}</p>
  </figure>;
}
