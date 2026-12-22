import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import type { LanguageCode } from "@/lib/i18n";
import { apiRequest, queryClient } from "@/lib/queryClient";

/** Switches the UI language and saves it to the signed-in user's profile. */
export function useLanguageChange() {
  const { user } = useAuth();
  const { i18n, t } = useTranslation();
  const { toast } = useToast();

  const updateLanguageMutation = useMutation({
    mutationFn: async (language: LanguageCode) => {
      const response = await apiRequest('PATCH', '/api/auth/user/language', { language });
      if (!response.ok) {
        throw new Error('Failed to update language');
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      queryClient.refetchQueries({ queryKey: ['/api/scenarios'], type: 'active' });
      queryClient.refetchQueries({ queryKey: ['/api/categories'], type: 'active' });
      queryClient.refetchQueries({ queryKey: ['/api/admin/scenarios'], type: 'active' });
    },
  });

  const handleLanguageChange = async (langCode: LanguageCode) => {
    if (!user) {
      i18n.changeLanguage(langCode);
      localStorage.setItem('preferredLanguage', langCode);
      return;
    }
    
    const previousLang = i18n.language;
    i18n.changeLanguage(langCode);
    localStorage.setItem('preferredLanguage', langCode);
    
    try {
      await updateLanguageMutation.mutateAsync(langCode);
    } catch (error) {
      i18n.changeLanguage(previousLang);
      localStorage.setItem('preferredLanguage', previousLang);
      toast({
        title: t('common.error'),
        description: t('settings.languageUpdateFailed'),
        variant: "destructive"
      });
    }
  };

  return handleLanguageChange;
}
