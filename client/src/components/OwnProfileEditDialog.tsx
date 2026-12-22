import { useAuth } from "@/hooks/useAuth";
import { ProfileEditDialog } from "./ProfileEditDialog";

export function OwnProfileEditDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <ProfileEditDialog
      open={open}
      onOpenChange={onOpenChange}
      currentUser={{
        id: user.id,
        email: user.email || "",
        name: user.name || "",
        role: user.role,
        profileImage: user.profileImage,
        tier: user.tier,
        organization: (user as any).organization,
        company: (user as any).company,
      }}
    />
  );
}
