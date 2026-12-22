import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import type { OverrideAuditEntry, OverrideAuditSummary } from "@shared/organizationOverrideAudit";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type AuditCursor = { createdAt: string; id: string };
type AuditPage = { entries: OverrideAuditEntry[]; hasMore: boolean; nextCursor: AuditCursor | null };

/** Remount on organization/filter changes so pagination never crosses scopes. */
export function ScenarioOverrideHistory({ organizationId, scenarioId }: { organizationId: string; scenarioId: string }) {
  const { t, i18n } = useTranslation();
  const fieldLabel = (field: string) => t(`admin.contentManagement.overrideUi.history.fields.${field}`, { defaultValue: field });
  const summary = (value: OverrideAuditSummary) => {
    if (!value.configured) return t("admin.contentManagement.overrideUi.history.unconfigured");
    return Object.entries(value.counts).map(([field, count]) => t("admin.contentManagement.overrideUi.history.fieldCount", { field: fieldLabel(field), count })).join(" · ")
      + (Object.keys(value.evaluationWeights).length ? ` / ${t("admin.contentManagement.overrideUi.history.relativeWeights", { weights: JSON.stringify(value.evaluationWeights) })}` : "");
  };
  const [pageCursors, setPageCursors] = useState<(AuditCursor | null)[]>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const cursor = pageCursors[pageIndex] ?? null;
  const query = useQuery<AuditPage>({
    queryKey: ["/api/admin/scenario-overrides", "audit-logs", organizationId, scenarioId, cursor?.createdAt ?? null, cursor?.id ?? null],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "25" });
      if (scenarioId) params.set("scenarioId", scenarioId);
      if (cursor) {
        params.set("cursorCreatedAt", cursor.createdAt);
        params.set("cursorId", cursor.id);
      }
      const response = await apiRequest("GET", `/api/admin/scenario-overrides/organization/${encodeURIComponent(organizationId)}/audit-logs?${params}`);
      return response.json();
    },
  });
  const goToNextPage = () => {
    const nextCursor = query.data?.nextCursor;
    if (!nextCursor) return;
    setPageCursors(current => [...current.slice(0, pageIndex + 1), nextCursor]);
    setPageIndex(index => index + 1);
  };
  return <Card>
    <CardHeader><CardTitle>{t("admin.contentManagement.overrideUi.history.title")}</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("admin.contentManagement.overrideUi.history.description")}</p>
      <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={query.isFetching}>{t("admin.contentManagement.overrideUi.history.refresh")}</Button>
      {query.isLoading ? <p role="status">{t("admin.contentManagement.overrideUi.history.loading")}</p>
        : query.isError ? <p role="alert">{t("admin.contentManagement.overrideUi.history.loadError")}</p>
        : !query.data?.entries.length ? <p>{t("admin.contentManagement.overrideUi.history.empty")}</p>
        : <Table><TableHeader><TableRow>
          <TableHead>{t("admin.contentManagement.overrideUi.history.colTime")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.history.colActor")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.history.colAction")}</TableHead><TableHead>{t("admin.contentManagement.overrideUi.history.colSummary")}</TableHead>
        </TableRow></TableHeader><TableBody>{query.data.entries.map(entry => <TableRow key={entry.id}>
          <TableCell>{new Date(entry.createdAt).toLocaleString(i18n.resolvedLanguage || i18n.language)}</TableCell>
          <TableCell className="break-all">{entry.actorName ?? t("admin.contentManagement.overrideUi.history.unknownActor")}<div className="text-xs text-muted-foreground">{entry.actorUserId ?? t("admin.contentManagement.overrideUi.history.deletedAdmin")}</div></TableCell>
          <TableCell>{entry.action === "scenario_override_deleted" ? t("admin.contentManagement.overrideUi.history.actionDelete") : t("admin.contentManagement.overrideUi.history.actionSave")}<div className="break-all text-xs">{entry.targetId}</div></TableCell>
          <TableCell>
            <div>{t("admin.contentManagement.overrideUi.history.changedFields", { fields: entry.metadata.changedFields.map(fieldLabel).join(", ") || t("admin.contentManagement.overrideUi.history.noFieldChanges") })}</div>
            <div>{t("admin.contentManagement.overrideUi.history.before", { summary: summary(entry.metadata.before) })}</div><div>{t("admin.contentManagement.overrideUi.history.after", { summary: summary(entry.metadata.after) })}</div>
          </TableCell>
        </TableRow>)}</TableBody></Table>}
      <p className="text-sm text-muted-foreground">{t("admin.contentManagement.overrideUi.history.page", { page: pageIndex + 1 })}</p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={pageIndex === 0 || query.isFetching} onClick={() => setPageIndex(index => Math.max(0, index - 1))}>{t("admin.contentManagement.overrideUi.history.prev")}</Button>
        <Button variant="outline" size="sm" disabled={!query.data?.hasMore || !query.data.nextCursor || query.isFetching || query.isError} onClick={goToNextPage}>{t("admin.contentManagement.overrideUi.history.next")}</Button>
      </div>
    </CardContent>
  </Card>;
}
