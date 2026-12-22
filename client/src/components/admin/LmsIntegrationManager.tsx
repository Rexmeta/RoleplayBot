import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Copy, Download, GraduationCap, Package, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

interface LmsToolConfig {
  baseUrl: string;
  oidcLoginUrl: string;
  launchUrl: string;
  jwksUrl: string;
}

interface LtiPlatform {
  id: string;
  name: string;
  issuer: string;
  clientId: string;
  deploymentId: string | null;
  authLoginUrl: string;
  authTokenUrl: string;
  jwksUrl: string;
  defaultScenarioId: string | null;
  passingScore: number;
  allowedOrigins: string[];
  isActive: boolean;
  createdAt: string;
}

interface ScormPackageItem {
  id: string;
  name: string;
  scenarioId: string;
  personaId: string | null;
  scormVersion: "1.2" | "2004_3rd" | "2004_4th";
  passingScore: number;
  language: string;
  difficulty: number;
  isActive: boolean;
  createdAt: string;
}

interface LmsLaunchItem {
  id: string;
  protocol: "lti13" | "scorm12" | "scorm2004";
  scenarioId: string;
  lmsUserName: string | null;
  lmsUserId: string | null;
  status: string;
  scoreRaw: number | null;
  scoreMax: number;
  passed: boolean | null;
  passingScore: number;
  passbackStatus: string;
  passbackError: string | null;
  passbackAttempts: number;
  createdAt: string;
  completedAt: string | null;
}

export function LmsIntegrationManager() {
  const { t } = useTranslation();
  const { toast } = useToast();

  const { data: config } = useQuery<LmsToolConfig>({
    queryKey: ["/api/admin/lms/config"],
  });

  const { data: platformsData } = useQuery<{ platforms: LtiPlatform[] }>({
    queryKey: ["/api/admin/lms/platforms"],
  });

  const { data: packagesData } = useQuery<{ packages: ScormPackageItem[] }>({
    queryKey: ["/api/admin/lms/scorm-packages"],
  });

  const { data: launchesData, refetch: refetchLaunches, isFetching: launchesFetching } = useQuery<{ launches: LmsLaunchItem[] }>({
    queryKey: ["/api/admin/lms/launches"],
  });

  const { data: scenariosData } = useQuery<any[]>({
    queryKey: ["/api/scenarios"],
  });

  const scenarios = Array.isArray(scenariosData) ? scenariosData : [];
  const platforms = platformsData?.platforms ?? [];
  const packages = packagesData?.packages ?? [];
  const launches = launchesData?.launches ?? [];

  // LTI Platform form state
  const [pName, setPName] = useState("");
  const [pIssuer, setPIssuer] = useState("");
  const [pClientId, setPClientId] = useState("");
  const [pDeploymentId, setPDeploymentId] = useState("");
  const [pAuthLoginUrl, setPAuthLoginUrl] = useState("");
  const [pAuthTokenUrl, setPAuthTokenUrl] = useState("");
  const [pJwksUrl, setPJwksUrl] = useState("");
  const [pScenarioId, setPScenarioId] = useState("");
  const [pPassingScore, setPPassingScore] = useState("70");

  // SCORM Package form state
  const [sName, setSName] = useState("");
  const [sScenarioId, setSScenarioId] = useState("");
  const [sVersion, setSVersion] = useState<"1.2" | "2004_3rd" | "2004_4th">("1.2");
  const [sPassingScore, setSPassingScore] = useState("70");
  const [sLanguage, setSLanguage] = useState("ko");

  const copyText = (label: string, value: string) => {
    navigator.clipboard.writeText(value).then(() => {
      toast({ title: t("adminConsole.lms.copied", { label }), description: value });
    }).catch(() => {});
  };

  const createPlatformMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/lms/platforms", {
        name: pName.trim(),
        issuer: pIssuer.trim(),
        clientId: pClientId.trim(),
        deploymentId: pDeploymentId.trim() || null,
        authLoginUrl: pAuthLoginUrl.trim(),
        authTokenUrl: pAuthTokenUrl.trim(),
        jwksUrl: pJwksUrl.trim(),
        defaultScenarioId: pScenarioId || null,
        passingScore: Number(pPassingScore) || 70,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/platforms"] });
      setPName("");
      setPIssuer("");
      setPClientId("");
      setPDeploymentId("");
      setPAuthLoginUrl("");
      setPAuthTokenUrl("");
      setPJwksUrl("");
      toast({ title: t("adminConsole.lms.platformRegistered") });
    },
    onError: (err: any) => {
      toast({ title: t("adminConsole.lms.registerFailed"), description: err.message, variant: "destructive" });
    },
  });

  const deletePlatformMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/admin/lms/platforms/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/platforms"] });
      toast({ title: t("adminConsole.lms.platformDeleted") });
    },
  });

  const createScormMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/lms/scorm-packages", {
        name: sName.trim(),
        scenarioId: sScenarioId,
        scormVersion: sVersion,
        passingScore: Number(sPassingScore) || 70,
        language: sLanguage,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/scorm-packages"] });
      setSName("");
      toast({ title: t("adminConsole.lms.scormCreated"), description: t("adminConsole.lms.scormDownloadHint") });
    },
    onError: (err: any) => {
      toast({ title: t("adminConsole.lms.scormFailed"), description: err.message, variant: "destructive" });
    },
  });

  const deleteScormMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/admin/lms/scorm-packages/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/scorm-packages"] });
      toast({ title: t("adminConsole.lms.scormDeleted") });
    },
  });

  const retryPassbackMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/lms/launches/${id}/retry-passback`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/lms/launches"] });
      toast({ title: t("adminConsole.lms.gradeResent") });
    },
    onError: (err: any) => {
      toast({ title: t("adminConsole.lms.gradeResendFailed"), description: err.message, variant: "destructive" });
    },
  });

  const protocolLabel = (p: string) => {
    if (p === "lti13") return "LTI 1.3";
    if (p === "scorm12") return "SCORM 1.2";
    return "SCORM 2004";
  };

  return (
    <div className="space-y-6">
      <Tabs defaultValue="lti" className="space-y-4">
        <TabsList>
          <TabsTrigger value="lti" className="gap-1.5">
            <GraduationCap className="h-4 w-4" />
            {t("adminConsole.lms.ltiTab")}
          </TabsTrigger>
          <TabsTrigger value="scorm" className="gap-1.5">
            <Package className="h-4 w-4" />
            {t("adminConsole.lms.scormTab")}
          </TabsTrigger>
          <TabsTrigger value="launches" className="gap-1.5">
            <RefreshCw className="h-4 w-4" />
            {t("adminConsole.lms.launchTab", { count: launches.length })}
          </TabsTrigger>
        </TabsList>

        {/* ── LTI 1.3 Tab ── */}
        <TabsContent value="lti" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("adminConsole.lms.toolInfo")}</CardTitle>
              <CardDescription>
                {t("adminConsole.lms.toolInfoDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { label: "OIDC Login URL", value: config?.oidcLoginUrl || "" },
                { label: "Target Link / Redirect URI", value: config?.launchUrl || "" },
                { label: "Public JWKS URL", value: config?.jwksUrl || "" },
              ].map((row) => (
                <div key={row.label} className="flex items-center gap-2">
                  <Label className="w-48 text-xs text-muted-foreground shrink-0">{row.label}</Label>
                  <Input value={row.value} readOnly className="font-mono text-xs" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(row.label, row.value)}
                    disabled={!row.value}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("adminConsole.lms.registerTitle")}</CardTitle>
              <CardDescription>
                {t("adminConsole.lms.registerDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">{t("adminConsole.lms.platformName")}</Label>
                  <Input value={pName} onChange={(e) => setPName(e.target.value)} placeholder={t("adminConsole.lms.platformPlaceholder")} />
                </div>
                <div>
                  <Label className="text-xs">Issuer (iss)</Label>
                  <Input value={pIssuer} onChange={(e) => setPIssuer(e.target.value)} placeholder="https://lms.example.com" />
                </div>
                <div>
                  <Label className="text-xs">Client ID</Label>
                  <Input value={pClientId} onChange={(e) => setPClientId(e.target.value)} placeholder={t("adminConsole.lms.clientId")} />
                </div>
                <div>
                  <Label className="text-xs">{t("adminConsole.lms.deploymentId")}</Label>
                  <Input value={pDeploymentId} onChange={(e) => setPDeploymentId(e.target.value)} placeholder={t("adminConsole.lms.deploymentPlaceholder")} />
                </div>
                <div>
                  <Label className="text-xs">OIDC Authentication URL</Label>
                  <Input value={pAuthLoginUrl} onChange={(e) => setPAuthLoginUrl(e.target.value)} placeholder="https://lms.example.com/mod/lti/auth.php" />
                </div>
                <div>
                  <Label className="text-xs">{t("adminConsole.lms.tokenUrl")}</Label>
                  <Input value={pAuthTokenUrl} onChange={(e) => setPAuthTokenUrl(e.target.value)} placeholder="https://lms.example.com/mod/lti/token.php" />
                </div>
                <div>
                  <Label className="text-xs">Platform JWKS URL</Label>
                  <Input value={pJwksUrl} onChange={(e) => setPJwksUrl(e.target.value)} placeholder="https://lms.example.com/mod/lti/certs.php" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">{t("adminConsole.lms.defaultScenario")}</Label>
                    <Select value={pScenarioId} onValueChange={setPScenarioId}>
                      <SelectTrigger><SelectValue placeholder={t("adminConsole.lms.selectScenario")} /></SelectTrigger>
                      <SelectContent>
                        {scenarios.map((s: any) => (
                          <SelectItem key={s.id} value={s.id}>{s.title || s.id}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">{t("adminConsole.lms.passingInput")}</Label>
                    <Input type="number" min={0} max={100} value={pPassingScore} onChange={(e) => setPPassingScore(e.target.value)} />
                  </div>
                </div>
              </div>
              <Button
                onClick={() => createPlatformMutation.mutate()}
                disabled={createPlatformMutation.isPending || !pName || !pIssuer || !pClientId || !pAuthLoginUrl || !pAuthTokenUrl || !pJwksUrl}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                {t("adminConsole.lms.register")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("adminConsole.lms.registered", { count: platforms.length })}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminConsole.language.name")}</TableHead>
                    <TableHead>Issuer</TableHead>
                    <TableHead>Client ID</TableHead>
                    <TableHead>{t("adminConsole.lms.passingScore")}</TableHead>
                    <TableHead className="text-right">{t("adminConsole.lms.manage")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {platforms.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-8">
                        {t("adminConsole.lms.noPlatforms")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    platforms.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">{p.name}</TableCell>
                        <TableCell className="font-mono text-xs">{p.issuer}</TableCell>
                        <TableCell className="font-mono text-xs">{p.clientId}</TableCell>
                        <TableCell>{t("adminConsole.lms.points", { passingScore: p.passingScore })}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deletePlatformMutation.mutate(p.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── SCORM 1.2 / 2004 Tab ── */}
        <TabsContent value="scorm" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("adminConsole.lms.scormCreateTitle")}</CardTitle>
              <CardDescription>
                {t("adminConsole.lms.scormCreateDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <Label className="text-xs">{t("adminConsole.lms.packageName")}</Label>
                  <Input value={sName} onChange={(e) => setSName(e.target.value)} placeholder={t("adminConsole.lms.packagePlaceholder")} />
                </div>
                <div>
                  <Label className="text-xs">{t("adminConsole.dashboard.scenarios")}</Label>
                  <Select value={sScenarioId} onValueChange={setSScenarioId}>
                    <SelectTrigger><SelectValue placeholder={t("adminConsole.lms.selectScenario")} /></SelectTrigger>
                    <SelectContent>
                      {scenarios.map((s: any) => (
                        <SelectItem key={s.id} value={s.id}>{s.title || s.id}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">{t("adminConsole.lms.scormVersion")}</Label>
                  <Select value={sVersion} onValueChange={(v) => setSVersion(v as any)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1.2">SCORM 1.2</SelectItem>
                      <SelectItem value="2004_3rd">SCORM 2004 (3rd Edition)</SelectItem>
                      <SelectItem value="2004_4th">SCORM 2004 (4th Edition)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-xs">{t("adminConsole.lms.passingInput")}</Label>
                    <Input type="number" min={0} max={100} value={sPassingScore} onChange={(e) => setSPassingScore(e.target.value)} />
                  </div>
                  <div>
                    <Label className="text-xs">{t("adminConsole.language.group")}</Label>
                    <Select value={sLanguage} onValueChange={setSLanguage}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ko">{t("adminConsole.lms.korean")}</SelectItem>
                        <SelectItem value="en">English</SelectItem>
                        <SelectItem value="ja">日本語</SelectItem>
                        <SelectItem value="zh">中文</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
              <Button
                onClick={() => createScormMutation.mutate()}
                disabled={createScormMutation.isPending || !sName || !sScenarioId}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                {t("adminConsole.lms.createPackage")}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("adminConsole.lms.created", { count: packages.length })}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminConsole.language.name")}</TableHead>
                    <TableHead>{t("adminConsole.lms.version")}</TableHead>
                    <TableHead>{t("adminConsole.lms.passingScore")}</TableHead>
                    <TableHead>{t("adminConsole.language.group")}</TableHead>
                    <TableHead className="text-right">{t("adminConsole.lms.downloadDelete")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {packages.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-8">
                        {t("adminConsole.lms.noPackages")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    packages.map((pkg) => (
                      <TableRow key={pkg.id}>
                        <TableCell className="font-medium">{pkg.name}</TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {pkg.scormVersion === "1.2"
                              ? "SCORM 1.2"
                              : pkg.scormVersion === "2004_4th"
                                ? "SCORM 2004 4th"
                                : "SCORM 2004 3rd"}
                          </Badge>
                        </TableCell>
                        <TableCell>{t("adminConsole.lms.points", { passingScore: pkg.passingScore })}</TableCell>
                        <TableCell>{pkg.language}</TableCell>
                        <TableCell className="text-right space-x-1">
                          <Button variant="outline" size="sm" asChild>
                            <a href={`/api/admin/lms/scorm-packages/${pkg.id}/download`} download>
                              <Download className="h-3.5 w-3.5 mr-1" />
                              ZIP
                            </a>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteScormMutation.mutate(pkg.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Launches & Real-Time Passback Tab ── */}
        <TabsContent value="launches" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">{t("adminConsole.lms.historyTitle")}</CardTitle>
                <CardDescription>{t("adminConsole.lms.historyDesc")}</CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => refetchLaunches()} disabled={launchesFetching}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${launchesFetching ? "animate-spin" : ""}`} />
                {t("adminConsole.dashboard.refresh")}
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminConsole.lms.method")}</TableHead>
                    <TableHead>{t("adminConsole.lms.learner")}</TableHead>
                    <TableHead>{t("adminConsole.userEditor.state")}</TableHead>
                    <TableHead>{t("adminConsole.lms.aiScore")}</TableHead>
                    <TableHead>{t("adminConsole.lms.gradePassback")}</TableHead>
                    <TableHead className="text-right">{t("adminConsole.lms.resend")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {launches.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-8">
                        {t("adminConsole.lms.noLaunches")}
                      </TableCell>
                    </TableRow>
                  ) : (
                    launches.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <Badge variant="secondary">{protocolLabel(item.protocol)}</Badge>
                        </TableCell>
                        <TableCell className="text-sm">{item.lmsUserName || item.lmsUserId || "-"}</TableCell>
                        <TableCell>
                          <Badge variant={item.status === "completed" ? "default" : "outline"}>
                            {item.status === "completed" ? t("adminConsole.history.completed") : t("adminConsole.history.inProgress")}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium">
                          {item.scoreRaw !== null ? (
                            <span className={item.passed ? "text-emerald-600" : "text-red-600"}>
                              {item.scoreRaw} / {item.scoreMax} ({item.passed ? t("adminConsole.lms.passed") : t("adminConsole.lms.failed")})
                            </span>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.protocol === "lti13" ? (
                            <span
                              className={
                                item.passbackStatus === "sent"
                                  ? "text-emerald-600"
                                  : item.passbackStatus === "failed"
                                    ? "text-destructive"
                                    : "text-muted-foreground"
                              }
                              title={item.passbackError || undefined}
                            >
                              {item.passbackStatus}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">{t("adminConsole.lms.scormBridge")}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {item.protocol === "lti13" && item.status === "completed" && item.passbackStatus !== "sent" && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => retryPassbackMutation.mutate(item.id)}
                              disabled={retryPassbackMutation.isPending}
                            >
                              <RotateCcw className="h-3.5 w-3.5 mr-1" />
                              {t("adminConsole.lms.resend")}
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
