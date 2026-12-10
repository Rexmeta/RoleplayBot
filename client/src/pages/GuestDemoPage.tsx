import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, MessageSquare, Mic, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GuestProfileDialog } from "@/components/guest/GuestProfileDialog";
import { GuestTrialRoom } from "@/components/guest/GuestTrialRoom";
import { useAuth } from "@/hooks/useAuth";
import { GuestDemoError, activateGuestTrialToken, guestDemoRequest } from "@/lib/guestDemo";
import type { GuestDemoView, GuestProfile, GuestScenario, GuestTrialView } from "@shared/guestDemo";

const viewKey = ["guest-demo"] as const;
const demoPath = "/api/guest/demo";

export default function GuestDemoPage() {
  const { t } = useTranslation();
  const { guestLogin } = useAuth();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [picked, setPicked] = useState<GuestScenario | null>(null);
  const view = useQuery({
    queryKey: viewKey, queryFn: () => guestDemoRequest<GuestDemoView>(demoPath),
    retry: false, staleTime: 0,
  });
  const trial = view.data?.trial ?? null;
  const expired = view.error instanceof GuestDemoError && view.error.code === "guest_session_required";

  useEffect(() => {
    if (trial) activateGuestTrialToken(trial.token);
  }, [trial]);

  const copy = (key: string, options?: Record<string, unknown>) => t(`guest.trial.${key}`, options);
  const errorText = (code: string) => copy(`errors.${code}`, { defaultValue: copy("errors.guest_unavailable") });

  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      await fn();
    } catch (error) {
      const code = error instanceof GuestDemoError ? error.code : "guest_unavailable";
      setActionError(code);
      if (["guest_session_required", "guest_turn_changed", "guest_turn_pending"].includes(code)) {
        void view.refetch();
      }
    } finally {
      setBusy(false);
    }
  }

  function startSession() {
    return act(async () => {
      const result = await guestLogin();
      if (!result.success) throw new GuestDemoError(result.code || "guest_unavailable");
      await view.refetch();
    });
  }

  function startTrial(profile: GuestProfile) {
    if (!picked) return;
    void act(async () => {
      const created = await guestDemoRequest<GuestTrialView>(`${demoPath}/trial`, { scenarioId: picked.id, profile });
      activateGuestTrialToken(created.token);
      client.setQueryData<GuestDemoView>(viewKey, { scenarios: [], progress: null, trial: created });
      setPicked(null);
    });
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 sm:px-8 sm:py-10">
      <div className={trial ? "mx-auto max-w-6xl" : "mx-auto max-w-3xl"}>
        <Link href="/auth" className="inline-flex items-center gap-2 rounded-sm text-sm font-medium text-slate-600 hover:text-indigo-700">
          <ArrowLeft size={16} aria-hidden="true" />{copy("back")}
        </Link>
        <header className="mb-6 mt-5">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
            <MessageSquare size={19} aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{copy("title")}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">{copy("description")}</p>
        </header>

        {view.isPending && <p role="status" className="text-sm text-slate-600">{t("common.loading")}</p>}
        {expired && (
          <div className="rounded-xl border bg-white p-5">
            <p className="mb-3 text-sm text-slate-600">{copy("startHint")}</p>
            <Button disabled={busy} onClick={() => void startSession()}>{t("auth.guestLogin")}</Button>
          </div>
        )}
        {view.isError && !expired && (
          <div className="rounded-xl border bg-white p-5">
            <p role="alert" className="mb-3 text-sm text-red-800">{errorText("guest_unavailable")}</p>
            <Button variant="outline" onClick={() => void view.refetch()}>{copy("retry")}</Button>
          </div>
        )}

        {!view.isError && view.data && !trial && (
          <section aria-label={copy("choose")} className="space-y-3">
            <h2 className="text-base font-semibold">{copy("choose")}</h2>
            {view.data.scenarios.length === 0 && (
              <div className="rounded-xl border bg-white p-5 text-sm text-slate-600">
                <p>{copy("empty")}</p>
                <Button className="mt-3" variant="outline" onClick={() => void view.refetch()}>{copy("retry")}</Button>
              </div>
            )}
            {view.data.scenarios.map(scenario => (
              <article key={scenario.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                <h3 className="font-semibold text-slate-900">{scenario.title}</h3>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-medium">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">텍스트</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800"><Mic size={12} aria-hidden="true" />음성 대화</span>
                  {scenario.liveAvatar && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-800"><Radio size={12} aria-hidden="true" />라이브 아바타</span>
                  )}
                </div>
                <p className="mt-2 text-sm text-slate-600">{scenario.description}</p>
                <Button type="button" className="mt-4 gap-2" variant="outline" disabled={busy} onClick={() => { setActionError(""); setPicked(scenario); }}>
                  {copy("start")} <ArrowRight size={16} aria-hidden="true" />
                </Button>
              </article>
            ))}
          </section>
        )}

        {trial && <GuestTrialRoom key={trial.personaRunId} trial={trial} onEnded={() => void view.refetch()} />}
        <GuestProfileDialog
          open={!!picked && !trial} scenarioTitle={picked?.title ?? ""} busy={busy}
          error={actionError ? errorText(actionError) : ""}
          onCancel={() => { setPicked(null); setActionError(""); }} onSubmit={startTrial}
        />
        {actionError && !picked && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{errorText(actionError)}</p>}
      </div>
    </main>
  );
}
