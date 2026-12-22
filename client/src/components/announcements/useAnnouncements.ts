import { useQuery } from "@tanstack/react-query";
import type { AnnouncementItem } from "@shared/schema";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";

export const ANNOUNCEMENTS_KEY = "/api/announcements";

export function useAnnouncements() {
  const { user } = useAuth();
  return useQuery<AnnouncementItem[]>({
    queryKey: [ANNOUNCEMENTS_KEY, user?.id],
    queryFn: async () => (await apiRequest("GET", ANNOUNCEMENTS_KEY)).json(),
    enabled: !!user,
    // Pick up notices posted while the page stays open.
    refetchInterval: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
    staleTime: 60 * 1000,
  });
}
