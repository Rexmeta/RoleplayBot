import { useState } from "react";
import { useLocalizedQuery } from "@/hooks/useLocalizedQuery";
import { toContentLocale } from "@shared/contentLocale";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Mail, Lock, User, Folder, Globe, Building2, Users } from "lucide-react";
import { SUPPORTED_LANGUAGES } from "@/lib/i18n";

interface Category {
  id: string;
  name: string;
  description?: string;
}

interface Company {
  id: string;
  name: string;
  code: string;
}

interface Organization {
  id: string;
  name: string;
  code: string;
  companyId: string;
}

type RegisterFormData = {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
};

interface RegisterFormProps {
  onSwitchToLogin: () => void;
}

export function RegisterForm({ onSwitchToLogin }: RegisterFormProps) {
  const { register: registerUser } = useAuth();
  const { toast } = useToast();
  const { i18n, t } = useTranslation();
  const [isLoading, setIsLoading] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("");
  const [categoryError, setCategoryError] = useState<string>("");
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [selectedOrganizationId, setSelectedOrganizationId] = useState<string>("");
  const [wantsIntegration, setWantsIntegration] = useState(false);
  const [integrationService, setIntegrationService] = useState("");
  const [integrationPurpose, setIntegrationPurpose] = useState("");
  const [integrationError, setIntegrationError] = useState("");
  const [selectedLanguage, setSelectedLanguage] = useState<string>(i18n.language || 'ko');

  const contentLocale = toContentLocale(i18n.language) ?? "ko";

  const registerSchema = z.object({
    name: z.string().min(1, t('auth.nameRequired')).max(50, t('auth.nameMax')),
    email: z.string().email(t('auth.emailInvalid')),
    password: z.string()
      .min(8, t('auth.passwordMinLength'))
      .regex(/[A-Z]/, t('auth.passwordUppercase'))
      .regex(/[a-z]/, t('auth.passwordLowercase'))
      .regex(/[0-9]/, t('auth.passwordNumber'))
      .regex(/[!@#$%^&*(),.?":{}|<>]/, t('auth.passwordSpecial')),
    confirmPassword: z.string().min(1, t('auth.confirmPasswordRequired')),
  }).refine((data) => data.password === data.confirmPassword, {
    message: t('auth.passwordMismatch'),
    path: ["confirmPassword"],
  });

  const { data: companies = [] } = useQuery<Company[]>({
    queryKey: ['/api/public/companies'],
    queryFn: async () => {
      const res = await fetch('/api/public/companies');
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
    staleTime: 1000 * 60 * 30,
  });

  const { data: organizations = [] } = useQuery<Organization[]>({
    queryKey: ['/api/public/organizations', selectedCompanyId, contentLocale],
    queryFn: async () => {
      if (!selectedCompanyId) return [];
      const res = await fetch(`/api/public/organizations?companyId=${selectedCompanyId}&lang=${contentLocale}`);
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
    enabled: !!selectedCompanyId,
    // Keeps the chosen organization displayed while a language switch reloads names.
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === selectedCompanyId ? previous : undefined,
    staleTime: 1000 * 60 * 30,
  });

  const { data: categories = [] } = useLocalizedQuery<Category[]>('/api/categories');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  const onSubmit = async (data: RegisterFormData) => {
    if (!selectedCategoryId) {
      setCategoryError(t('auth.categoryRequired'));
      return;
    }
    if (wantsIntegration && !integrationService.trim()) {
      setIntegrationError(t('auth.integrationServiceRequired', '서비스 이름을 입력해주세요.'));
      return;
    }
    try {
      setIsLoading(true);
      const categoryToSubmit = selectedCategoryId;
      const companyToSubmit = selectedCompanyId && selectedCompanyId.length > 0 ? selectedCompanyId : undefined;
      const organizationToSubmit = selectedOrganizationId && selectedOrganizationId.length > 0 ? selectedOrganizationId : undefined;
      await registerUser(data.email, data.password, data.name, categoryToSubmit, companyToSubmit, organizationToSubmit, selectedLanguage,
        wantsIntegration ? { serviceName: integrationService.trim(), purpose: integrationPurpose.trim() } : undefined);
      i18n.changeLanguage(selectedLanguage);
      localStorage.setItem('preferredLanguage', selectedLanguage);
      toast({
        title: t('auth.registerSuccess'),
        description: t('auth.welcomeMessage'),
      });
    } catch (error: any) {
      console.error("Register error:", error);
      toast({
        title: t('auth.registerError'),
        description: error.message || t('auth.registerError'),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleCompanyChange = (value: string) => {
    setSelectedCompanyId(value);
    setSelectedOrganizationId("");
  };

  return (
    <Card className="w-full max-w-md mx-auto" data-testid="card-register">
      <CardHeader className="space-y-1">
        <CardTitle className="text-2xl text-center" data-testid="text-register-title">
          {t('auth.registerTitle')}
        </CardTitle>
        <CardDescription className="text-center" data-testid="text-register-description">
          {t('auth.registerDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name" data-testid="label-name">
              {t('auth.name')}
            </Label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
              <Input
                id="name"
                type="text"
                placeholder={t('auth.namePlaceholder')}
                className="pl-10"
                data-testid="input-name"
                {...register("name")}
              />
            </div>
            {errors.name && (
              <p className="text-sm text-red-500" data-testid="error-name">
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="language" data-testid="label-language">
              {t('common.language')}
            </Label>
            <div className="relative">
              <Globe className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4 z-10" />
              <Select
                value={selectedLanguage}
                onValueChange={(value) => {
                  setSelectedLanguage(value);
                  i18n.changeLanguage(value);
                }}
              >
                <SelectTrigger className="pl-10" data-testid="select-language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <SelectItem key={lang.code} value={lang.code}>
                      <span className="flex items-center gap-2">
                        <span>{lang.flag}</span>
                        <span>{lang.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="company" data-testid="label-company">
              {t('auth.company', '소속 회사')}
            </Label>
            <div className="relative">
              <Building2 className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4 z-10" />
              <Select
                value={selectedCompanyId}
                onValueChange={handleCompanyChange}
              >
                <SelectTrigger className="pl-10" data-testid="select-company">
                  <SelectValue placeholder={t('auth.companyPlaceholder', '회사를 선택하세요')} />
                </SelectTrigger>
                <SelectContent>
                  {companies.map((company) => (
                    <SelectItem key={company.id} value={company.id}>
                      {company.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {selectedCompanyId && (
            <div className="space-y-2">
              <Label htmlFor="organization" data-testid="label-organization">
                {t('auth.organization', '소속 조직')}
              </Label>
              <div className="relative">
                <Users className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4 z-10" />
                <Select
                  value={selectedOrganizationId}
                  onValueChange={setSelectedOrganizationId}
                >
                  <SelectTrigger className="pl-10" data-testid="select-organization">
                    <SelectValue placeholder={t('auth.organizationPlaceholder', '조직을 선택하세요')} />
                  </SelectTrigger>
                  <SelectContent>
                    {organizations.map((org) => (
                      <SelectItem key={org.id} value={org.id}>
                        {org.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="category" data-testid="label-category">
              {t('auth.category')} <span className="text-red-500">*</span>
            </Label>
            <div className="relative">
              <Folder className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4 z-10" />
              <Select
                value={selectedCategoryId}
                onValueChange={(value) => {
                  setSelectedCategoryId(value);
                  setCategoryError("");
                }}
              >
                <SelectTrigger
                  className={`pl-10 ${categoryError ? "border-red-500" : ""}`}
                  data-testid="select-category"
                >
                  <SelectValue placeholder={t('auth.categoryPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {categoryError && (
              <p className="text-sm text-red-500" data-testid="error-category">
                {categoryError}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="email" data-testid="label-email">
              {t('auth.email')}
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
              <Input
                id="email"
                type="email"
                placeholder={t('auth.emailPlaceholder')}
                className="pl-10"
                data-testid="input-email"
                {...register("email")}
              />
            </div>
            {errors.email && (
              <p className="text-sm text-red-500" data-testid="error-email">
                {errors.email.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password" data-testid="label-password">
              {t('auth.password')}
            </Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
              <Input
                id="password"
                type="password"
                placeholder={t('auth.passwordHint')}
                className="pl-10"
                data-testid="input-password"
                {...register("password")}
              />
            </div>
            {errors.password && (
              <p className="text-sm text-red-500" data-testid="error-password">
                {errors.password.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmPassword" data-testid="label-confirm-password">
              {t('auth.confirmPassword')}
            </Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
              <Input
                id="confirmPassword"
                type="password"
                placeholder={t('auth.confirmPasswordPlaceholder')}
                className="pl-10"
                data-testid="input-confirm-password"
                {...register("confirmPassword")}
              />
            </div>
            {errors.confirmPassword && (
              <p className="text-sm text-red-500" data-testid="error-confirm-password">
                {errors.confirmPassword.message}
              </p>
            )}
          </div>

          <div className="space-y-3 rounded-md border border-slate-200 p-3" data-testid="section-integration-access">
            <div className="flex items-start gap-2">
              <Checkbox
                id="integration-access"
                checked={wantsIntegration}
                onCheckedChange={(v) => { setWantsIntegration(v === true); setIntegrationError(""); }}
                data-testid="checkbox-integration-access"
              />
              <div className="space-y-1">
                <Label htmlFor="integration-access" className="cursor-pointer">
                  {t('auth.integrationAccess', '외부 서비스에서 롤플레이를 연동해 사용하려고 합니다')}
                </Label>
                <p className="text-xs text-slate-500">
                  {t('auth.integrationAccessHint', '관리자 승인 후 API 키를 만들 수 있습니다. 가입은 바로 완료됩니다.')}
                </p>
              </div>
            </div>
            {wantsIntegration && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="integration-service">{t('auth.integrationService', '연동할 서비스 이름')} <span className="text-red-500">*</span></Label>
                  <Input
                    id="integration-service"
                    value={integrationService}
                    maxLength={100}
                    onChange={(e) => { setIntegrationService(e.target.value); setIntegrationError(""); }}
                    placeholder={t('auth.integrationServicePlaceholder', '예: OO게임, 사내 교육 포털')}
                    data-testid="input-integration-service"
                  />
                  {integrationError && <p className="text-sm text-red-500" data-testid="error-integration-service">{integrationError}</p>}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="integration-purpose">{t('auth.integrationPurpose', '사용 목적 (선택)')}</Label>
                  <Textarea
                    id="integration-purpose"
                    value={integrationPurpose}
                    maxLength={1000}
                    rows={3}
                    onChange={(e) => setIntegrationPurpose(e.target.value)}
                    placeholder={t('auth.integrationPurposePlaceholder', '어떤 용도로 연동하는지 간단히 적어주세요.')}
                    data-testid="input-integration-purpose"
                  />
                </div>
              </div>
            )}
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={isLoading}
            data-testid="button-register"
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t('auth.registering')}
              </>
            ) : (
              t('auth.registerButton')
            )}
          </Button>

          <div className="text-center text-sm">
            <span className="text-gray-600">{t('auth.hasAccount')} </span>
            <button
              type="button"
              onClick={onSwitchToLogin}
              className="text-blue-600 hover:underline font-medium"
              data-testid="button-switch-to-login"
            >
              {t('auth.loginButton')}
            </button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
