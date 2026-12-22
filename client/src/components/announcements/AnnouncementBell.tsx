import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bell } from "lucide-react";
import type { AnnouncementItem } from "@shared/schema";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { ANNOUNCEMENTS_KEY, useAnnouncements } from "./useAnnouncements";

/** Notification icon: announcement list with an unread mark. Opening an item marks it read. */
export function AnnouncementBell({ className = "" }: { className?: string }) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const client = useQueryClient();
  const { data, isError, refetch } = useAnnouncements();
  const [openId, setOpenId] = useState<string | null>(null);
  const items = data ?? [];
  const unread = items.filter(item => !item.read).length;

  const markRead = useMutation({
    mutationFn: async (id: string) => { await apiRequest("POST", `${ANNOUNCEMENTS_KEY}/${encodeURIComponent(id)}/read`); },
    onSuccess: () => client.invalidateQueries({ queryKey: [ANNOUNCEMENTS_KEY] }),
    onError: () => {
      toast({ title: t("announcements.admin.failed"), variant: "destructive" });
      void refetch();
    },
  });

  const toggle = (item: AnnouncementItem) => {
    const next = openId === item.id ? null : item.id;
    setOpenId(next);
    if (next && !item.read) markRead.mutate(item.id);
  };

  const label = unread ? `${t("menu.notifications")} · ${t("announcements.unread", { count: unread })}` : t("menu.notifications");

  return (
    <Popover onOpenChange={(open) => { if (open) void refetch(); else setOpenId(null); }}>
      <PopoverTrigger className={`relative ${className}`} aria-label={label} title={label} data-testid="sidebar-notifications">
        <Bell className="h-4 w-4" aria-hidden />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white" data-testid="notifications-unread">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-80">
        <p className="text-sm font-semibold text-slate-900">{t("menu.notifications")}</p>
        {isError ? (
          <p role="alert" className="mt-2 text-sm text-red-600">{t("announcements.loadError")}</p>
        ) : !data ? (
          <p className="mt-2 text-sm text-slate-500">{t("common.loading")}</p>
        ) : items.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500" data-testid="sidebar-notifications-empty">{t("menu.noNotifications")}</p>
        ) : (
          <ul className="mt-2 max-h-[50vh] divide-y divide-slate-100 overflow-y-auto">
            {items.map(item => (
              <li key={item.id}>
                <button type="button" onClick={() => toggle(item)} aria-expanded={openId === item.id} className="w-full rounded-md px-1 py-2 text-left hover:bg-slate-50" data-testid={`announcement-${item.id}`}>
                  <span className="flex items-start gap-2">
                    <span className={`min-w-0 flex-1 break-words text-sm ${item.read ? "text-slate-600" : "font-semibold text-slate-900"}`}>{item.title}</span>
                    {!item.read && <span className="flex-shrink-0 rounded-full bg-red-100 px-1.5 text-[10px] font-bold text-red-700">{t("announcements.newBadge")}</span>}
                  </span>
                  <span className="text-xs text-slate-400">{new Date(item.createdAt).toLocaleDateString(i18n.language)}</span>
                </button>
                {openId === item.id && <p className="whitespace-pre-wrap break-words px-1 pb-2 text-sm text-slate-700">{item.content}</p>}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
