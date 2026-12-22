import { Loader2, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useAdminAvatarTest } from "./useAdminAvatarTest";

type TestState = ReturnType<typeof useAdminAvatarTest>;

/** Connection controls only. AvatarRouter owns admission and session policy. */
export function AvatarTestPreflightView({ test }: { test: TestState }) {
  const { t } = useTranslation();
  if (test.recoverable) return null;
  return <Button type="button" onClick={() => void test.createSession()} disabled={test.creating}>
    {test.creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
    {test.creating
      ? t("admin.contentManagement.persona.avatarPanels.connectingRouter")
      : t("admin.contentManagement.persona.avatarPanels.connectAvatar")}
  </Button>;
}

export function AvatarTestHeader({ test: _test }: { test: TestState }) {
  const { t } = useTranslation();
  return <p className="text-sm text-muted-foreground">{t("admin.contentManagement.persona.avatarPanels.preflightDesc")}</p>;
}
