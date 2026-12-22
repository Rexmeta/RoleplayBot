import { useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Check, Globe, Plug, UserCog } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/useAuth";
import { useLanguageChange } from "@/hooks/useLanguageChange";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n";
import { OwnProfileEditDialog } from "./OwnProfileEditDialog";
import { roleConfig } from "./UserProfileMenu";

const rowClass = "flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2 text-left text-sm text-slate-700 hover:bg-indigo-50 hover:text-indigo-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";

export function PersonalSettingsPanel() {
  const { user } = useAuth();
  const { i18n, t } = useTranslation();
  const changeLanguage = useLanguageChange();
  const [showProfileEdit, setShowProfileEdit] = useState(false);
  if (!user) return null;

  const role = user.role || "user";
  const roleInfo = roleConfig[role] || roleConfig.user;
  const currentLang = SUPPORTED_LANGUAGES.find(lang => lang.code === i18n.language) || SUPPORTED_LANGUAGES[0];

  return (
    <section className="border-t border-slate-200 pt-3" aria-label={t('menu.personalSettings')} data-testid="personal-settings">
      <div className="px-2 pb-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-slate-900">{user.name || t('common.user')}</span>
          <Badge className={`${roleInfo.bgColor} ${roleInfo.color} text-xs`} data-testid="sidebar-role-badge">
            {t(`roles.${role}`)}
          </Badge>
        </div>
        <p className="truncate text-xs text-slate-500" title={user.email || ""} data-testid="sidebar-email">{user.email}</p>
      </div>

      <button type="button" className={rowClass} onClick={() => setShowProfileEdit(true)} data-testid="sidebar-profile-edit">
        <UserCog className="h-4 w-4" aria-hidden />
        {t('menu.profileEdit')}
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger className={rowClass} data-testid="sidebar-language">
          <Globe className="h-4 w-4" aria-hidden />
          <span>{t('common.language')}</span>
          <span className="ml-auto text-xs text-slate-500">{currentLang.name}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" className="w-44">
          {SUPPORTED_LANGUAGES.map((lang) => (
            <DropdownMenuItem key={lang.code} onClick={() => changeLanguage(lang.code)} data-testid={`sidebar-language-${lang.code}`}>
              <span className="mr-2">{lang.flag}</span>
              <span>{lang.name}</span>
              {i18n.language === lang.code && <Check className="ml-auto h-4 w-4 text-green-600" aria-hidden />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Link href="/integration" className={rowClass} data-testid="sidebar-integration">
        <Plug className="h-4 w-4" aria-hidden />
        {t('menu.integration', '외부 서비스 연동')}
      </Link>

      <OwnProfileEditDialog open={showProfileEdit} onOpenChange={setShowProfileEdit} />
    </section>
  );
}
