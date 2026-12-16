import { useTranslation } from "react-i18next";
import type { SessionTiming } from "@shared/avatar/sessionTiming";

const duration = (seconds: number | null | undefined) => seconds == null ? "—"
  : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Render only router observations; do not extrapolate playback from wall time. */
export function AvatarSessionTiming({ timing, reportFailed = false }: { timing?: SessionTiming; reportFailed?: boolean }) {
  const { t } = useTranslation();
  const observed = timing?.evidence === "authenticated_client_report" && !!timing.clientVideoReportedAt;
  return <section className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600"
    aria-label={t("avatar.sessionTiming.aria")} data-testid="avatar-session-timing">
    <dl className="flex flex-wrap gap-x-5 gap-y-2">
      <div><dt>{t("avatar.sessionTiming.routerElapsed")}</dt><dd className="font-mono">{duration(timing?.routerElapsedSeconds)}</dd></div>
      <div><dt>{t("avatar.sessionTiming.preparation")}</dt><dd className="font-mono">{duration(observed ? timing?.preparationSeconds : null)}</dd></div>
      <div><dt>{t("avatar.sessionTiming.connected")}</dt><dd className="font-mono">{duration(observed ? timing?.connectedSeconds : null)}</dd></div>
    </dl>
    {!observed && <p className="mt-2">{t("avatar.sessionTiming.noReport")}</p>}
    <p className="mt-2">{t("avatar.sessionTiming.basis")}</p>
    {reportFailed && <p role="status" className="mt-2 text-amber-800">{t("avatar.sessionTiming.reportFailed")}</p>}
  </section>;
}
