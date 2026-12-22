import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { Building2, ClipboardCheck, FileText, Globe2, Plus, Sparkles, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import type { CreateKind } from "@/hooks/useCreateRequest";

const ITEMS = [
  { kind: "scenario", tab: "manage-scenarios", label: "menu.create.scenario", icon: FileText },
  { kind: "ai-scenario", tab: "manage-scenarios", label: "menu.create.aiScenario", icon: Sparkles },
  { kind: "culture", tab: "culture-map", label: "menu.create.culture", icon: Globe2 },
  { kind: "persona", tab: "manage-personas", label: "menu.create.persona", icon: UserRound },
  { kind: "criteria", tab: "evaluation-criteria", label: "menu.create.criteria", icon: ClipboardCheck },
  { kind: "organization", tab: "manage-structure", label: "menu.create.organization", icon: Building2 },
] as const satisfies readonly { kind: CreateKind; tab: string; label: string; icon: unknown }[];

/** Sidebar "new" button for operators and system administrators. */
export function CreateMenu({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  if (user?.role !== "admin" && user?.role !== "operator") return null;

  // Same rule as the organization tree: only admins and company-level operators add organizations.
  const scope = user as { assignedCompanyId?: string | null; assignedOrganizationId?: string | null; assignedCategoryId?: string | null };
  const canAddOrganization = user.role === "admin"
    || Boolean(scope.assignedCompanyId && !scope.assignedOrganizationId && !scope.assignedCategoryId);
  const label = t("menu.create.button");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={compact ? "icon" : "default"}
          className={`mb-3 flex-shrink-0 rounded-xl border-slate-200 bg-white text-indigo-800 hover:bg-indigo-50 hover:text-indigo-900 ${compact ? "h-11 w-11" : "h-10 w-full justify-start"}`}
          aria-label={label}
          title={label}
          data-testid="create-menu"
        >
          <Plus className={`h-4 w-4 ${compact ? "" : "mr-2"}`} aria-hidden />
          {!compact && label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {ITEMS.filter(item => item.kind !== "organization" || canAddOrganization).map(({ kind, tab, label: itemLabel, icon: Icon }) => (
          <DropdownMenuItem
            key={kind}
            onClick={() => navigate(`/admin-management?tab=${tab}&create=${kind}`)}
            data-testid={`create-menu-${kind}`}
          >
            <Icon className="mr-2 h-4 w-4" aria-hidden />
            {t(itemLabel)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
