import { useCreateRequest } from "@/hooks/useCreateRequest";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { CultureBehaviorExperiment } from "./CultureBehaviorExperiment";
import { CultureProfilesManager } from "./CultureProfilesManager";
import { CultureProfileCreatePage } from "./CultureProfileCreatePage";
import { Info, Plus } from "lucide-react";

type WorkspacePanel = "profiles" | "experiment";

export function CultureMapWorkspace() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [activePanel, setActivePanel] = useState<WorkspacePanel>("profiles");
  const [noticeOpen, setNoticeOpen] = useState(false);
  const profilesTabRef = useRef<HTMLButtonElement>(null);
  const visiblePanel = !isAdmin && activePanel === "experiment" ? "profiles" : activePanel;
  const [createOpen, setCreateOpen] = useState(false);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const createdRef = useRef(false);
  useCreateRequest("culture", () => setCreateOpen(true));
  const closeCreate = () => { createdRef.current = false; setCreateOpen(false); };
  const onCreated = () => {
    createdRef.current = true;
    setCreateOpen(false);
    setActivePanel("profiles");
  };
  const restoreCreateFocus = (event: Event) => {
    event.preventDefault();
    const target = createdRef.current ? profilesTabRef.current : createButtonRef.current;
    createdRef.current = false;
    target?.focus({ preventScroll: true });
  };

  return (
    <Tabs value={visiblePanel} onValueChange={(value) => setActivePanel(value as WorkspacePanel)} className="space-y-5" aria-label={t("admin.contentManagement.culture.workspaceLabel")}>
      <div className="flex items-center gap-2 border-b border-teal-200/80">
        <TabsList className="h-auto min-w-0 flex-1 flex-wrap justify-start gap-1 rounded-none bg-transparent p-0" aria-label={t("admin.contentManagement.culture.featuresLabel")}>
          <TabsTrigger
            ref={profilesTabRef}
            value="profiles"
            className={`rounded-none border-b-2 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
              visiblePanel === "profiles"
                ? "border-teal-700 bg-transparent text-teal-950"
                : "border-transparent bg-transparent text-slate-600 hover:border-teal-300 hover:text-teal-900"
            }`}
          >
            <span className="font-semibold">{t("admin.contentManagement.culture.profiles")}</span>
          </TabsTrigger>
          {isAdmin && (
            <TabsTrigger
              value="experiment"
              className={`rounded-none border-b-2 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 ${
                visiblePanel === "experiment"
                  ? "border-teal-700 bg-transparent text-teal-950"
                  : "border-transparent bg-transparent text-slate-600 hover:border-teal-300 hover:text-teal-900"
              }`}
            >
              <span className="font-semibold">{t("admin.contentManagement.culture.experiment")}</span>
            </TabsTrigger>
          )}
        </TabsList>
        <button
          ref={createButtonRef}
          type="button"
          aria-haspopup="dialog"
          onClick={() => setCreateOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-teal-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />{t("admin.contentManagement.culture.createProfile")}
        </button>
        <TooltipProvider delayDuration={250}>
          <Tooltip>
            <Popover open={noticeOpen} onOpenChange={setNoticeOpen}>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <button type="button" aria-label={t("admin.contentManagement.culture.sourceNoticeLabel")} className="mr-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-teal-800 transition-colors hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700">
                    <Info className="h-[18px] w-[18px]" aria-hidden="true" />
                  </button>
                </PopoverTrigger>
              </TooltipTrigger>
              {!noticeOpen && <TooltipContent side="bottom" className="max-h-[min(70dvh,24rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto whitespace-normal border-teal-200 bg-teal-50 text-left text-sm leading-relaxed text-teal-950">
                {t("admin.contentManagement.culture.sourceNotice", { disclaimer: t("admin.contentManagement.culture.disclaimer") })}
              </TooltipContent>}
              <PopoverContent side="bottom" align="end" className="max-h-[min(70dvh,24rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto border-teal-200 bg-teal-50 text-sm leading-relaxed text-teal-950">
                {t("admin.contentManagement.culture.sourceNotice", { disclaimer: t("admin.contentManagement.culture.disclaimer") })}
              </PopoverContent>
            </Popover>
          </Tooltip>
        </TooltipProvider>
      </div>

      <TabsContent value="profiles" forceMount className="data-[state=inactive]:hidden" hidden={visiblePanel !== "profiles"}>
        <CultureProfilesManager showCreateAction={false} />
      </TabsContent>
      {isAdmin && (
        <TabsContent value="experiment" forceMount className="data-[state=inactive]:hidden" hidden={visiblePanel !== "experiment"}>
          <CultureBehaviorExperiment />
        </TabsContent>
      )}
      {createOpen && <CultureProfileCreatePage onCreated={onCreated} onCancel={closeCreate} onCloseAutoFocus={restoreCreateFocus} />}
    </Tabs>
  );
}
