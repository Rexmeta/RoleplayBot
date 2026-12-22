import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, RotateCcw, Save, Settings2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiRequest } from "@/lib/queryClient";
import {
  BASELINE_DUPLEX_CONFIG,
  duplexConfigSchema,
  type DuplexConfig,
} from "../../../../shared/duplexMode";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";

const settingsQueryKey = ["/api/system-admin/settings/voice_duplex"] as const;

const booleanFields: Array<{
  key: keyof Pick<
    DuplexConfig,
    "interaction" | "playbackLifecycle" | "characterEmotion" |
      "expressionSync" | "evaluationSnapshot" | "silentReactions"
  >;
  label: string;
  description: string;
}> = [
  {
    key: "interaction",
    get label() { return i18n.t("adminConsole.duplex.interaction"); },
    get description() { return i18n.t("adminConsole.duplex.interactionDesc"); },
  },
  {
    key: "playbackLifecycle",
    get label() { return i18n.t("adminConsole.duplex.playback"); },
    get description() { return i18n.t("adminConsole.duplex.playbackDesc"); },
  },
  {
    key: "characterEmotion",
    get label() { return i18n.t("adminConsole.duplex.affect"); },
    get description() { return i18n.t("adminConsole.duplex.affectDesc"); },
  },
  {
    key: "expressionSync",
    get label() { return i18n.t("adminConsole.duplex.sync"); },
    get description() { return i18n.t("adminConsole.duplex.syncDesc"); },
  },
  {
    key: "evaluationSnapshot",
    get label() { return i18n.t("adminConsole.duplex.snapshot"); },
    get description() { return i18n.t("adminConsole.duplex.snapshotDesc"); },
  },
  {
    key: "silentReactions",
    get label() { return i18n.t("adminConsole.duplex.silent"); },
    get description() { return i18n.t("adminConsole.duplex.silentDesc"); },
  },
];

const validationMessages: Record<string, string> = {
  get playback_requires_interaction() { return i18n.t("adminConsole.duplex.needInteractionForPlayback"); },
  get character_requires_interaction() { return i18n.t("adminConsole.duplex.needInteractionForAffect"); },
  get expression_requires_character_and_playback() { return i18n.t("adminConsole.duplex.needForSync"); },
  get evaluation_requires_interaction_and_playback() { return i18n.t("adminConsole.duplex.needForSnapshot"); },
  get reactions_require_interaction() { return i18n.t("adminConsole.duplex.needInteractionForSilent"); },
  get barge_in_policy_requires_playback() { return i18n.t("adminConsole.duplex.needPlaybackForBarge"); },
  get voice_backchannel_not_verified() { return i18n.t("adminConsole.duplex.backchannelUnavailable"); },
};

async function fetchDuplexConfig(): Promise<DuplexConfig> {
  const response = await fetch(settingsQueryKey[0], {
    credentials: "include",
    headers: ((): Record<string, string> => {
      const token = localStorage.getItem("authToken");
      return token ? { Authorization: `Bearer ${token}` } : {};
    })(),
  });
  if (!response.ok) {
    const body = (await response.text()) || response.statusText;
    throw new Error(i18n.t("adminConsole.duplex.loadStatusError", { status: response.status, body }));
  }

  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error(i18n.t("adminConsole.duplex.badResponse"));
  }
  const setting = rows.find(
    (row): row is { category: unknown; key: unknown; value: unknown } =>
      typeof row === "object" &&
      row !== null &&
      "category" in row &&
      "key" in row &&
      row.category === "voice_duplex" &&
      row.key === "config",
  );

  if (!setting) return { ...BASELINE_DUPLEX_CONFIG };
  if (typeof setting.value !== "string") {
    throw new Error(i18n.t("adminConsole.duplex.valueNotString"));
  }

  let parsedValue: unknown;
  try {
    parsedValue = JSON.parse(setting.value);
  } catch {
    throw new Error(i18n.t("adminConsole.duplex.badJson"));
  }
  const parsedConfig = duplexConfigSchema.safeParse(parsedValue);
  if (!parsedConfig.success) {
    throw new Error(
      i18n.t("adminConsole.duplex.invalidSaved", { value: parsedConfig.error.issues
        .map((issue) => issue.message)
        .join(", ") }),
    );
  }
  return parsedConfig.data;
}

export function DuplexSettingsPanel() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const configQuery = useQuery({
    queryKey: settingsQueryKey,
    queryFn: fetchDuplexConfig,
  });
  const [config, setConfig] = useState<DuplexConfig>({ ...BASELINE_DUPLEX_CONFIG });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (configQuery.data) {
      setConfig(configQuery.data);
      setSaved(false);
    }
  }, [configQuery.data]);

  const validation = useMemo(() => duplexConfigSchema.safeParse(config), [config]);
  const validationErrors = validation.success
    ? []
    : validation.error.issues.map((issue) => validationMessages[issue.message] ?? issue.message);

  const saveMutation = useMutation({
    mutationFn: async (value: DuplexConfig) => {
      await apiRequest("PUT", "/api/system-admin/settings", {
        category: "voice_duplex",
        key: "config",
        value,
      });
    },
    onSuccess: async () => {
      setSaved(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: settingsQueryKey }),
        queryClient.invalidateQueries({ queryKey: ["/api/system-admin/settings"] }),
      ]);
    },
  });

  const setBoolean = (key: keyof DuplexConfig, checked: boolean) => {
    setSaved(false);
    saveMutation.reset();
    setConfig((current) => ({ ...current, [key]: checked }));
  };

  const resetToBaseline = () => {
    setSaved(false);
    saveMutation.reset();
    setConfig({ ...BASELINE_DUPLEX_CONFIG });
  };

  if (configQuery.isPending) {
    return (
      <Card data-testid="duplex-settings-loading" aria-busy="true">
        <CardHeader>
          <div className="h-5 w-48 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted" />
        </CardHeader>
        <CardContent className="space-y-4">
          {[1, 2, 3].map((item) => (
            <div key={item} className="h-16 animate-pulse rounded-md bg-muted/70" />
          ))}
        </CardContent>
      </Card>
    );
  }

  if (configQuery.isError) {
    return (
      <Alert variant="destructive" data-testid="duplex-settings-load-error">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>{t("adminConsole.duplex.loadFailed")}</AlertTitle>
        <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <span>{configQuery.error.message}</span>
          <Button variant="outline" size="sm" onClick={() => configQuery.refetch()} data-testid="duplex-settings-retry">
            {t("adminConsole.duplex.retry")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <Card className="overflow-hidden border-border/80" data-testid="duplex-settings-panel">
      <CardHeader className="border-b bg-muted/20">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-md border bg-background p-2 text-primary">
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>{t("adminConsole.duplex.title")}</CardTitle>
              <Badge variant="outline">{t("adminConsole.duplex.newOnly")}</Badge>
            </div>
            <CardDescription className="mt-1">
              {t("adminConsole.duplex.intro")}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-5">
        <Alert className="border-amber-300/70 bg-amber-50/60 text-amber-950 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{t("adminConsole.duplex.notActive")}</AlertTitle>
          <AlertDescription className="space-y-1.5">
            <p>{t("adminConsole.duplex.notActiveDesc")}</p>
            <p>{t("adminConsole.duplex.ledgerOnly")}</p>
            <p>{t("adminConsole.duplex.resetNote")}</p>
          </AlertDescription>
        </Alert>

        <section aria-labelledby="duplex-feature-heading">
          <div className="mb-2 flex items-center justify-between">
            <h3 id="duplex-feature-heading" className="text-sm font-semibold">{t("adminConsole.duplex.features")}</h3>
            <span className="text-xs text-muted-foreground">{t("adminConsole.duplex.prerequisites")}</span>
          </div>
          <div className="divide-y rounded-lg border">
            {booleanFields.map(({ key, label, description }) => (
              <div key={key} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <Label htmlFor={`duplex-${key}`} className="text-sm font-medium">{label}</Label>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
                </div>
                <Switch
                  id={`duplex-${key}`}
                  checked={config[key] as boolean}
                  onCheckedChange={(checked) => setBoolean(key, checked)}
                  aria-label={label}
                  data-testid={`duplex-toggle-${key}`}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border p-4" aria-labelledby="duplex-barge-heading">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 id="duplex-barge-heading" className="text-sm font-semibold">{t("adminConsole.duplex.bargePolicy")}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{t("adminConsole.duplex.bargeDesc")}</p>
            </div>
            <select
              id="duplex-barge-policy"
              value={config.bargeInPolicy}
              onChange={(event) => {
                setSaved(false);
                saveMutation.reset();
                setConfig((current) => ({
                  ...current,
                  bargeInPolicy: event.target.value as DuplexConfig["bargeInPolicy"],
                }));
              }}
              aria-label={t("adminConsole.duplex.bargePolicy")}
              data-testid="duplex-barge-in-policy"
              className="h-9 min-w-44 rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="baseline">{t("adminConsole.duplex.baseline")}</option>
              <option value="candidate">{t("adminConsole.duplex.candidate")}</option>
              <option value="confirmed">{t("adminConsole.duplex.confirmed")}</option>
            </select>
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-lg border border-dashed bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between" aria-labelledby="duplex-backchannel-heading">
          <div>
            <h3 id="duplex-backchannel-heading" className="text-sm font-semibold">{t("adminConsole.duplex.backchannel")}</h3>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
              {t("adminConsole.duplex.backchannelDesc")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t("adminConsole.duplex.unsupported")}</span>
            <Switch
              id="duplex-voice-backchannel"
              checked={false}
              disabled
              aria-label={t("adminConsole.duplex.backchannelUnsupported")}
              data-testid="duplex-toggle-voiceBackchannel"
            />
          </div>
        </section>

        {validationErrors.length > 0 && (
          <Alert variant="destructive" role="alert" data-testid="duplex-validation-errors">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>{t("adminConsole.duplex.checkCombination")}</AlertTitle>
            <AlertDescription>
              <ul className="mt-1 list-inside list-disc space-y-1">
                {validationErrors.map((message, index) => <li key={`${message}-${index}`}>{message}</li>)}
              </ul>
            </AlertDescription>
          </Alert>
        )}
        {saveMutation.isError && (
          <Alert variant="destructive" role="alert" data-testid="duplex-settings-save-error">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>{t("adminConsole.duplex.saveFailed")}</AlertTitle>
            <AlertDescription>{saveMutation.error.message}</AlertDescription>
          </Alert>
        )}
        {saved && (
          <p className="flex items-center gap-2 text-sm text-emerald-700" role="status" data-testid="duplex-settings-saved">
            <Check className="h-4 w-4" aria-hidden="true" />
            {t("adminConsole.duplex.saved")}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={resetToBaseline}
            disabled={saveMutation.isPending}
            data-testid="duplex-reset-baseline"
          >
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
            {t("adminConsole.duplex.reset")}
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (validation.success) saveMutation.mutate(validation.data);
            }}
            disabled={!validation.success || saveMutation.isPending}
            aria-busy={saveMutation.isPending}
            data-testid="duplex-save"
          >
            <Save className="mr-2 h-4 w-4" aria-hidden="true" />
            {saveMutation.isPending ? t("adminConsole.duplex.saving") : t("adminConsole.duplex.save")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default DuplexSettingsPanel;
