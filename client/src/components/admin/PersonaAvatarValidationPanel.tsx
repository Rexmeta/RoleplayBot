import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AvatarTestPreflightView } from "@/components/admin/avatarTest/AvatarTestPreflightView";
import { AvatarTestSessionView } from "@/components/admin/avatarTest/AvatarTestSessionView";
import { useAdminAvatarTest } from "@/components/admin/avatarTest/useAdminAvatarTest";

// Keep the existing BFF path compatible; it no longer performs playback validation.
const connectionEndpoint = (assetId: string) =>
  `/api/admin/personas/live-avatar/assets/${encodeURIComponent(assetId)}/validation`;

export function PersonaAvatarValidationPanel({ assetId, assetName, onActivityChange }: {
  assetId: string; assetName: string; onReported?: () => void; onActivityChange?: (active: boolean) => void;
}) {
  const { t } = useTranslation();
  const test = useAdminAvatarTest(connectionEndpoint(assetId));
  const activityRef = useRef(onActivityChange);
  activityRef.current = onActivityChange;
  useEffect(() => {
    activityRef.current?.(test.creating || test.stopping || Boolean(test.session && !test.terminal));
  }, [test.creating, test.stopping, test.session, test.terminal]);
  return <section className="space-y-3 rounded-md border p-3" aria-label={t("admin.contentManagement.persona.avatarPanels.selectedAvatarConnectionAria")}>
    <p className="text-sm font-medium">{t("admin.contentManagement.persona.avatarPanels.selectedAvatarConnectionTitle", { name: assetName })}</p>
    <AvatarTestPreflightView test={test} />
    {test.error && <p role="alert" className="text-sm text-destructive">{test.error}</p>}
    {test.stopWarning && <p role="alert" className="text-sm text-destructive">{test.stopWarning}</p>}
    {test.session && <AvatarTestSessionView test={test} />}
  </section>;
}
