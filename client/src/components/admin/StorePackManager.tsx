import { useLocalizedQuery } from "@/hooks/useLocalizedQuery";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Loader2, Plus, Pencil, Trash2, ShoppingBag, Users, BookOpen, CheckCircle, DollarSign } from "lucide-react";

interface StorePack {
  id: string;
  name: string;
  description: string;
  coverImageKey: string | null;
  priceUsd: number;
  planTierMinimum: string | null;
  isActive: boolean;
  scenarioCount: number;
  personaCount: number;
  createdAt: string;
  updatedAt: string;
}

interface StoreEntitlement {
  id: string;
  orgId: string;
  packId: string;
  unlockedAt: string;
  unlockedBy: string | null;
  pack: StorePack | null;
}

interface Organization {
  id: string;
  name: string;
  code: string | null;
}

interface RevenueSummary {
  totalEntitlements: number;
  revenueUsd: number;
  byPack: { packId: string; packName: string; count: number; revenueUsd: number }[];
}

const PLAN_TIERS = ["starter", "pro", "enterprise"];

function PackFormDialog({
  open,
  onClose,
  editing,
}: {
  open: boolean;
  onClose: () => void;
  editing: StorePack | null;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [form, setForm] = useState({
    name: editing?.name ?? "",
    description: editing?.description ?? "",
    priceUsd: editing?.priceUsd ?? 0,
    planTierMinimum: editing?.planTierMinimum ?? "",
    isActive: editing?.isActive ?? true,
  });

  // Sync form state whenever the dialog opens or editing target changes
  useEffect(() => {
    if (open) {
      setForm({
        name: editing?.name ?? "",
        description: editing?.description ?? "",
        priceUsd: editing?.priceUsd ?? 0,
        planTierMinimum: editing?.planTierMinimum ?? "",
        isActive: editing?.isActive ?? true,
      });
    }
  }, [open, editing?.id]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        name: form.name,
        description: form.description,
        priceUsd: form.priceUsd,
        planTierMinimum: form.planTierMinimum || null,
        isActive: form.isActive,
      };
      if (editing) {
        const res = await apiRequest("PUT", `/api/store/admin/packs/${editing.id}`, body);
        return res.json();
      } else {
        const res = await apiRequest("POST", "/api/store/admin/packs", body);
        return res.json();
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/store/admin/packs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/store/admin/revenue"] });
      toast({ title: editing ? t("adminConsole.store.packUpdated") : t("adminConsole.store.packCreated") });
      onClose();
    },
    onError: (err: any) => {
      toast({ title: t("adminConsole.store.error"), description: err.message, variant: "destructive" });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? t("adminConsole.store.editPack") : t("adminConsole.store.createPack")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1">
            <Label>{t("adminConsole.store.nameRequired")}</Label>
            <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder={t("adminConsole.store.packName")} />
          </div>
          <div className="space-y-1">
            <Label>{t("adminConsole.store.description")}</Label>
            <AutoResizeTextarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder={t("adminConsole.store.describePack")} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{t("adminConsole.store.priceUsd")}</Label>
              <Input type="number" min="0" step="0.01" value={form.priceUsd} onChange={e => setForm(f => ({ ...f, priceUsd: parseFloat(e.target.value) || 0 }))} />
            </div>
            <div className="space-y-1">
              <Label>{t("adminConsole.store.minPlanTier")}</Label>
              <Select value={form.planTierMinimum || "none"} onValueChange={v => setForm(f => ({ ...f, planTierMinimum: v === "none" ? "" : v }))}>
                <SelectTrigger><SelectValue placeholder={t("adminConsole.store.none")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("adminConsole.store.nonePerPack")}</SelectItem>
                  {PLAN_TIERS.map(tier => <SelectItem key={tier} value={tier}>{tier}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Switch checked={form.isActive} onCheckedChange={v => setForm(f => ({ ...f, isActive: v }))} id="pack-active" />
            <Label htmlFor="pack-active">{t("adminConsole.store.activeVisible")}</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("adminConsole.store.cancel")}</Button>
          <Button onClick={() => saveMutation.mutate()} disabled={!form.name || saveMutation.isPending}>
            {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {editing ? t("adminConsole.store.saveChanges") : t("adminConsole.store.createPack")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GrantEntitlementDialog({
  open,
  onClose,
  packs,
}: {
  open: boolean;
  onClose: () => void;
  packs: StorePack[];
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [orgId, setOrgId] = useState("");
  const [packId, setPackId] = useState("");

  const { data: orgs = [] } = useLocalizedQuery<Organization[]>("/api/admin/organizations", { enabled: open });

  const grantMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/store/entitlements", { orgId, packId });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/store/entitlements"] });
      queryClient.invalidateQueries({ queryKey: ["/api/store/admin/revenue"] });
      toast({ title: t("adminConsole.store.granted") });
      onClose();
    },
    onError: (err: any) => {
      toast({ title: t("adminConsole.store.error"), description: err.message, variant: "destructive" });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="w-full max-w-[calc(100vw-2rem)] sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("adminConsole.store.grantEntitlement")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1">
            <Label>{t("adminConsole.store.organization")}</Label>
            <Select value={orgId} onValueChange={setOrgId}>
              <SelectTrigger><SelectValue placeholder={t("adminConsole.store.selectOrganization")} /></SelectTrigger>
              <SelectContent>
                {orgs.map(o => <SelectItem key={o.id} value={o.id}>{o.name}{o.code ? ` (${o.code})` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>{t("adminConsole.store.pack")}</Label>
            <Select value={packId} onValueChange={setPackId}>
              <SelectTrigger><SelectValue placeholder={t("adminConsole.store.selectPack")} /></SelectTrigger>
              <SelectContent>
                {packs.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t("adminConsole.store.cancel")}</Button>
          <Button onClick={() => grantMutation.mutate()} disabled={!orgId || !packId || grantMutation.isPending}>
            {grantMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {t("adminConsole.store.grantAccess")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StorePackManager() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const [editingPack, setEditingPack] = useState<StorePack | null>(null);
  const [showGrantDialog, setShowGrantDialog] = useState(false);

  const { data: packs = [], isLoading: loadingPacks } = useQuery<StorePack[]>({
    queryKey: ["/api/store/admin/packs"],
  });

  const { data: entitlements = [], isLoading: loadingEntitlements } = useQuery<StoreEntitlement[]>({
    queryKey: ["/api/store/entitlements"],
  });

  const { data: revenue } = useQuery<RevenueSummary>({
    queryKey: ["/api/store/admin/revenue"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/store/admin/packs/${id}`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/store/admin/packs"] });
      toast({ title: t("adminConsole.store.packDeleted") });
    },
    onError: (err: any) => {
      toast({ title: t("adminConsole.store.error"), description: err.message, variant: "destructive" });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async ({ orgId, packId }: { orgId: string; packId: string }) => {
      const res = await apiRequest("DELETE", "/api/store/entitlements", { orgId, packId });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/store/entitlements"] });
      queryClient.invalidateQueries({ queryKey: ["/api/store/admin/revenue"] });
      toast({ title: t("adminConsole.store.revoked") });
    },
  });

  return (
    <div className="space-y-6">
      {revenue && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 text-muted-foreground mb-1"><DollarSign className="h-4 w-4" /><span className="text-sm">{t("adminConsole.store.totalRevenue")}</span></div>
              <div className="text-2xl font-bold">${revenue.revenueUsd.toFixed(2)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 text-muted-foreground mb-1"><CheckCircle className="h-4 w-4" /><span className="text-sm">{t("adminConsole.store.entitlements")}</span></div>
              <div className="text-2xl font-bold">{revenue.totalEntitlements}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center gap-2 text-muted-foreground mb-1"><ShoppingBag className="h-4 w-4" /><span className="text-sm">{t("adminConsole.store.activePacks")}</span></div>
              <div className="text-2xl font-bold">{packs.filter(p => p.isActive).length}</div>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base flex items-center gap-2"><ShoppingBag className="h-4 w-4" /> {t("adminConsole.store.contentPacks")}</CardTitle>
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="h-4 w-4 mr-1" /> {t("adminConsole.store.newPack")}
          </Button>
        </CardHeader>
        <CardContent>
          {loadingPacks ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" /></div>
          ) : packs.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">{t("adminConsole.store.noPacks")}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminConsole.store.name")}</TableHead>
                    <TableHead>{t("adminConsole.store.price")}</TableHead>
                    <TableHead>{t("adminConsole.store.minTier")}</TableHead>
                    <TableHead>{t("adminConsole.store.content")}</TableHead>
                    <TableHead>{t("adminConsole.store.status")}</TableHead>
                    <TableHead>ID</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {packs.map(pack => (
                    <TableRow key={pack.id}>
                      <TableCell className="font-medium">{pack.name}</TableCell>
                      <TableCell>{pack.priceUsd > 0 ? `$${pack.priceUsd.toFixed(2)}` : <Badge variant="secondary">{t("adminConsole.store.free")}</Badge>}</TableCell>
                      <TableCell>{pack.planTierMinimum ? <Badge variant="outline">{pack.planTierMinimum}+</Badge> : "—"}</TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2 text-sm text-muted-foreground">
                          <BookOpen className="h-3 w-3" />{pack.scenarioCount}
                          <Users className="h-3 w-3 ml-1" />{pack.personaCount}
                        </span>
                      </TableCell>
                      <TableCell>
                        {pack.isActive ? <Badge className="bg-green-100 text-green-700 hover:bg-green-100">{t("adminConsole.store.active")}</Badge> : <Badge variant="secondary">{t("adminConsole.store.inactive")}</Badge>}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground max-w-[120px] truncate">{pack.id}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setEditingPack(pack)}>
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => deleteMutation.mutate(pack.id)} className="text-destructive hover:text-destructive">
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-base flex items-center gap-2"><CheckCircle className="h-4 w-4" /> {t("adminConsole.store.entitlements")}</CardTitle>
          <Button size="sm" variant="outline" onClick={() => setShowGrantDialog(true)}>
            <Plus className="h-4 w-4 mr-1" /> {t("adminConsole.store.grantAccess")}
          </Button>
        </CardHeader>
        <CardContent>
          {loadingEntitlements ? (
            <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin" /></div>
          ) : entitlements.length === 0 ? (
            <p className="text-center text-muted-foreground py-6">{t("adminConsole.store.noEntitlements")}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminConsole.store.pack")}</TableHead>
                    <TableHead>{t("adminConsole.store.orgId")}</TableHead>
                    <TableHead>{t("adminConsole.store.unlockedAt")}</TableHead>
                    <TableHead>{t("adminConsole.store.revenue")}</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entitlements.map(e => (
                    <TableRow key={e.id}>
                      <TableCell className="font-medium">{e.pack?.name ?? e.packId}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{e.orgId}</TableCell>
                      <TableCell className="text-sm">{new Date(e.unlockedAt).toLocaleDateString(i18n.language, { dateStyle: "long" })}</TableCell>
                      <TableCell className="text-sm">{e.pack?.priceUsd ? `$${e.pack.priceUsd.toFixed(2)}` : "—"}</TableCell>
                      <TableCell>
                        <Button size="sm" variant="ghost" onClick={() => revokeMutation.mutate({ orgId: e.orgId, packId: e.packId })} className="text-destructive hover:text-destructive">
                          {t("adminConsole.store.revoke")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {revenue && revenue.byPack.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><DollarSign className="h-4 w-4" /> {t("adminConsole.store.revenueByPack")}</CardTitle></CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("adminConsole.store.pack")}</TableHead>
                    <TableHead>{t("adminConsole.store.unitsSold")}</TableHead>
                    <TableHead>{t("adminConsole.store.revenue")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {revenue.byPack.map(row => (
                    <TableRow key={row.packId}>
                      <TableCell className="font-medium">{row.packName}</TableCell>
                      <TableCell>{row.count}</TableCell>
                      <TableCell>${row.revenueUsd.toFixed(2)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <PackFormDialog open={showCreate || !!editingPack} onClose={() => { setShowCreate(false); setEditingPack(null); }} editing={editingPack} />
      <GrantEntitlementDialog open={showGrantDialog} onClose={() => setShowGrantDialog(false)} packs={packs} />
    </div>
  );
}
