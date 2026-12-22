import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { AnnouncementItem } from "@shared/schema";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { ANNOUNCEMENTS_KEY, useAnnouncements } from "./useAnnouncements";

type Draft = { id: string | null; title: string; content: string };

/** System-admin list and editor for the announcements under the notification icon. */
export function AnnouncementManager() {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const client = useQueryClient();
  const { data: items, isError } = useAnnouncements();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<AnnouncementItem | null>(null);

  const done = (message: string) => {
    void client.invalidateQueries({ queryKey: [ANNOUNCEMENTS_KEY] });
    toast({ title: t(message) });
  };
  const failed = () => toast({ title: t("announcements.admin.failed"), variant: "destructive" });

  const save = useMutation({
    mutationFn: async ({ id, title, content }: Draft) => {
      await apiRequest(id ? "PATCH" : "POST", id ? `${ANNOUNCEMENTS_KEY}/${encodeURIComponent(id)}` : ANNOUNCEMENTS_KEY, { title, content });
    },
    onSuccess: () => { setDraft(null); done("announcements.admin.saved"); },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `${ANNOUNCEMENTS_KEY}/${encodeURIComponent(id)}`); },
    onSuccess: () => done("announcements.admin.deleted"),
    onError: failed,
  });

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setDraft({ id: null, title: "", content: "" })} data-testid="announcement-create">
          <Plus className="mr-2 h-4 w-4" aria-hidden />
          {t("announcements.admin.create")}
        </Button>
      </div>

      {isError ? (
        <p role="alert" className="text-sm text-red-600">{t("announcements.loadError")}</p>
      ) : !items ? (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-slate-500">{t("announcements.admin.empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-white">
          {items.map(item => (
            <li key={item.id} className="flex items-start gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium text-slate-900">{item.title}</p>
                <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-sm text-slate-600">{item.content}</p>
                <p className="mt-1 text-xs text-slate-400">{new Date(item.createdAt).toLocaleDateString(i18n.language)}</p>
              </div>
              <Button variant="outline" size="icon" aria-label={t("announcements.admin.edit")} title={t("announcements.admin.edit")} onClick={() => setDraft({ id: item.id, title: item.title, content: item.content })} data-testid={`announcement-edit-${item.id}`}>
                <Pencil className="h-4 w-4" aria-hidden />
              </Button>
              <Button variant="outline" size="icon" aria-label={t("announcements.admin.delete")} title={t("announcements.admin.delete")} onClick={() => setDeleting(item)} data-testid={`announcement-delete-${item.id}`}>
                <Trash2 className="h-4 w-4 text-red-600" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!draft} onOpenChange={(open) => { if (!open && !save.isPending) setDraft(null); }}>
        {/* Clicking outside must not discard typed text. */}
        <DialogContent onInteractOutside={(event) => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{t(draft?.id ? "announcements.admin.editTitle" : "announcements.admin.create")}</DialogTitle>
            <DialogDescription>{t("announcements.admin.description")}</DialogDescription>
          </DialogHeader>
          {draft && (
            <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save.mutate(draft); }}>
              <div className="space-y-2">
                <Label htmlFor="announcement-title">{t("announcements.admin.title")}</Label>
                <Input id="announcement-title" maxLength={200} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="announcement-content">{t("announcements.admin.content")}</Label>
                <Textarea id="announcement-content" rows={8} maxLength={5000} value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDraft(null)} disabled={save.isPending}>{t("announcements.admin.cancel")}</Button>
                <Button type="submit" disabled={save.isPending || !draft.title.trim() || !draft.content.trim()} data-testid="announcement-save">{t("announcements.admin.save")}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("announcements.admin.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("announcements.admin.confirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("announcements.admin.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (deleting) remove.mutate(deleting.id); }} data-testid="announcement-delete-confirm">{t("announcements.admin.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
