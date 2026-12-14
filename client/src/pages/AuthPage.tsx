import { useState } from "react";
import { useSearch } from "wouter";
import { useTranslation } from "react-i18next";
import { LoginForm } from "@/components/auth/LoginForm";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { LanguageSelector } from "@/components/LanguageSelector";


export function AuthPage() {
  const search = useSearch();
  const [isLoginMode, setIsLoginMode] = useState(() => new URLSearchParams(search).get("mode") !== "register");
  const { t } = useTranslation();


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

        {isLoginMode ? (
          <LoginForm onSwitchToRegister={() => setIsLoginMode(false)} />
        ) : (
          <RegisterForm onSwitchToLogin={() => setIsLoginMode(true)} />
        )}
      </div>
    </div>
  );
}