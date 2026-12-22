import { useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Check, ChevronUp, Plug, Settings, User, UserCog } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { useLanguageChange } from "@/hooks/useLanguageChange";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n";
import { AnnouncementBell } from "./announcements/AnnouncementBell";
import { OwnProfileEditDialog } from "./OwnProfileEditDialog";
import { roleConfig } from "./UserProfileMenu";

const triggerClass = "flex h-10 items-center rounded-lg text-slate-600 hover:bg-indigo-50 hover:text-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 data-[state=open]:bg-indigo-50";
const iconTriggerClass = `${triggerClass} w-10 flex-shrink-0 justify-center`;

/** One-row account bar at the bottom of the sidebar: name, settings, notifications. */
export function PersonalSettingsPanel({ collapsed = false, expand }: { collapsed?: boolean; expand?: () => void } = {}) {
  const { user } = useAuth();
  const { i18n, t } = useTranslation();
  const changeLanguage = useLanguageChange();
  const [showProfileEdit, setShowProfileEdit] = useState(false);
  if (!user) return null;

  const role = user.role || "user";
  const roleInfo = roleConfig[role] || roleConfig.user;
  const name = user.name || t('common.user');

  if (collapsed) {
    // The narrow sidebar keeps the unread mark visible; the other controls need it expanded.
    return (
      <div className="flex flex-col items-center gap-1 border-t border-slate-200 pt-2" data-testid="personal-settings">
        <AnnouncementBell className={iconTriggerClass} />
        <button type="button" className={iconTriggerClass} onClick={expand} aria-label={t('menu.personalSettings')} title={t('menu.personalSettings')} data-testid="sidebar-personal-settings-toggle">
          <Settings className="h-4 w-4" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 border-t border-slate-200 pt-2" data-testid="personal-settings">
      <DropdownMenu>
        <DropdownMenuTrigger className={`${triggerClass} min-w-0 flex-1 gap-2 px-1.5`} data-testid="sidebar-account">
          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200">
            {user.profileImage
              ? <img src={user.profileImage} alt="" className="h-full w-full object-cover" />
              : <User className="h-4 w-4" aria-hidden />}
          </span>
          <span className="truncate text-sm font-semibold text-slate-900">{name}</span>
          <ChevronUp className="h-3.5 w-3.5 flex-shrink-0" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-60">
          <DropdownMenuLabel className="space-y-1 font-normal">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground" title={user.email || ""} data-testid="sidebar-email">{user.email}</p>
            <Badge className={`${roleInfo.bgColor} ${roleInfo.color} text-xs`} data-testid="sidebar-role-badge">
              {t(`roles.${role}`)}
            </Badge>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setShowProfileEdit(true)} data-testid="sidebar-profile-edit">
            <UserCog className="mr-2 h-4 w-4" aria-hidden />
            {t('menu.profileEdit')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger className={iconTriggerClass} aria-label={t('menu.settings')} title={t('menu.settings')} data-testid="sidebar-settings">
          <Settings className="h-4 w-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" className="w-52">
          <DropdownMenuLabel className="text-xs text-muted-foreground">{t('common.language')}</DropdownMenuLabel>
          {SUPPORTED_LANGUAGES.map((lang) => (
            <DropdownMenuItem key={lang.code} onClick={() => changeLanguage(lang.code)} data-testid={`sidebar-language-${lang.code}`}>
              <span className="mr-2">{lang.flag}</span>
              <span>{lang.name}</span>
              {i18n.language === lang.code && <Check className="ml-auto h-4 w-4 text-green-600" aria-hidden />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/integration" data-testid="sidebar-integration">
              <Plug className="mr-2 h-4 w-4" aria-hidden />
              {t('menu.integration', '외부 서비스 연동')}
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AnnouncementBell className={iconTriggerClass} />

      <OwnProfileEditDialog open={showProfileEdit} onOpenChange={setShowProfileEdit} />
    </div>
  );
}
