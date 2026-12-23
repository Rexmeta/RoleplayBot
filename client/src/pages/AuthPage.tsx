import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import { LoginForm } from "@/components/auth/LoginForm";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { LanguageSelector } from "@/components/LanguageSelector";


export function AuthPage() {
  const search = useSearch();
  const [isLoginMode, setIsLoginMode] = useState(() => new URLSearchParams(search).get("mode") !== "register");
  const { t } = useTranslation();
  const [enterprise, setEnterprise] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/enterprise/status", { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => setEnterprise(data?.enabled === true))
      .catch(() => {});
    return () => controller.abort();
  }, []);


  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4">
        <LanguageSelector />
      </div>
      
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2" data-testid="text-app-title">
            {t('auth.appTitle')}
          </h1>
          <p className="text-gray-600" data-testid="text-app-description">
            {t('auth.appDescription')}
          </p>
        </div>

        {enterprise && isLoginMode && (
          <a href="/api/enterprise/start" onClick={() => localStorage.removeItem("authToken")}
             className="mb-4 block rounded-lg border bg-white px-4 py-3 text-center font-medium text-slate-900 hover:bg-slate-50">
            Microsoft Entra ID · 회사 계정으로 로그인
          </a>
        )}
        {isLoginMode ? (
          <LoginForm onSwitchToRegister={() => setIsLoginMode(false)} />
        ) : (
          <RegisterForm onSwitchToLogin={() => setIsLoginMode(true)} />
        )}
      </div>
    </div>
  );
}
