import { lazy, Suspense, useEffect, useState } from 'react';
import { safeAuthTarget, solutionLaunch } from '@shared/solutionLaunch';
import { Switch, Route, Redirect, useSearch, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/components/auth/AuthProvider";
import { useAuth } from "@/hooks/useAuth";
import "@/lib/i18n";

const Intro = lazy(() => import("@/pages/intro"));
const Home = lazy(() => import("@/pages/home"));
const MyPage = lazy(() => import("@/pages/MyPage"));
const Analytics = lazy(() => import("@/pages/Analytics"));
const CompetencyStudio = lazy(() => import("@/pages/CompetencyStudio"));
const AdminDashboard = lazy(() => import("@/pages/admin-dashboard"));
const AdminManagement = lazy(() => import("@/pages/admin-management"));
const AIGeneratorPage = lazy(() => import("@/pages/ai-generator"));
const SystemAdminPage = lazy(() => import("@/pages/system-admin"));
const ConversationView = lazy(() => import("@/pages/ConversationView"));
const FeedbackView = lazy(() => import("@/pages/FeedbackView"));
const ParticipantHistory = lazy(() => import("@/pages/ParticipantHistory"));
const HelpPage = lazy(() => import("@/pages/HelpPage"));
const IntegrationPage = lazy(() => import("@/pages/IntegrationPage"));
const PrivacyPolicy = lazy(() => import("@/pages/privacy-policy"));
const AboutPage = lazy(() => import("@/pages/AboutPage"));
const NotFound = lazy(() => import("@/pages/not-found"));
const AuthPage = lazy(() => import("@/pages/AuthPage").then((m) => ({ default: m.AuthPage })));
const FreeChatPage = lazy(() => import("@/pages/FreeChatPage"));
const StorePage = lazy(() => import("@/pages/StorePage"));
const PersonaDiscoveryPage = lazy(() => import("@/pages/PersonaDiscoveryPage"));
const PersonaProfilePage = lazy(() => import("@/pages/PersonaProfilePage"));
const PersonaCreatePage = lazy(() => import("@/pages/PersonaCreatePage"));
const PersonaScenesPage = lazy(() => import("@/pages/PersonaScenesPage"));
const PersonaSceneCreatePage = lazy(() => import("@/pages/PersonaSceneCreatePage"));
const PersonaSceneDetailPage = lazy(() => import("@/pages/PersonaSceneDetailPage"));
const HRAnalytics = lazy(() => import("@/pages/HRAnalytics"));
const GuestDemoPage = lazy(() => import("@/pages/GuestDemoPage"));
const PlayPage = lazy(() => import("@/pages/PlayPage"));
const LmsPlayPage = lazy(() => import("@/pages/LmsPlayPage"));

function PageLoader() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-3"></div>
        <p className="text-sm text-gray-600">로딩 중...</p>
      </div>
    </div>
  );
}

function AdminRoute({ component: Component }: { component: React.ComponentType }) {
  const { user } = useAuth();
  if (user?.role !== 'admin') {
    return <NotFound />;
  }
  return <Component />;
}

function AfterAuth() {
  const search = useSearch();
  const [target] = useState(() => {
    const launch = solutionLaunch('/home', search);
    if (launch) return launch.target;
    try { return safeAuthTarget(sessionStorage.getItem("redirectAfterAuth")); }
    catch { return "/home"; }
  });
  useEffect(() => { try { sessionStorage.removeItem("redirectAfterAuth"); } catch {} }, []);
  return <Redirect to={target} replace />;
}

function ProtectedRouter() {
  const { isAuthenticated, isLoading } = useAuth();
  const [pathname] = useLocation();
  const search = useSearch();

  // 로딩 중일 때 스피너 표시
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">로딩 중...</p>
        </div>
      </div>
    );
  }

  // 인증되지 않은 사용자 — public routes pass through, all others go to login
  if (!isAuthenticated) {
    const launch = solutionLaunch(pathname, search);
    if (launch) return <Redirect to={launch.target.replace('/home?', '/auth?')} replace />;
    return (
      <Switch>
        <Route path="/store" component={StorePage} />
        <Route path="/help" component={HelpPage} />
        <Route path="/privacy-policy" component={PrivacyPolicy} />
        <Route path="/about" component={AboutPage} />
        <Route component={AuthPage} />
      </Switch>
    );
  }

  // 인증된 사용자는 기존 라우트들로
  return (
    <Switch>
      <Route path="/auth" component={AfterAuth} />
      <Route path="/" component={Intro} />
      <Route path="/home" component={Home} />
      <Route path="/mypage" component={MyPage} />
      <Route path="/integration" component={IntegrationPage} />
      <Route path="/analytics" component={Analytics} />
      <Route path="/analytics/hr" component={HRAnalytics} />
      <Route path="/chat/:conversationId" component={ConversationView} />
      <Route path="/feedback/:conversationId" component={FeedbackView} />
      <Route path="/admin/competency" component={CompetencyStudio} />
      <Route path="/admin/participant/:userId" component={ParticipantHistory} />
      <Route path="/admin" component={AdminDashboard} />
      <Route path="/admin-dashboard" component={AdminDashboard} />
      <Route path="/admin-management" component={AdminManagement} />
      <Route path="/ai-generator" component={AIGeneratorPage} />
      <Route path="/system-admin" component={SystemAdminPage} />
      <Route path="/free-chat">{() => <AdminRoute component={FreeChatPage} />}</Route>
      <Route path="/persona/scene/create">{() => <AdminRoute component={PersonaSceneCreatePage} />}</Route>
      <Route path="/persona/scene/:id/edit">{() => <AdminRoute component={PersonaSceneCreatePage} />}</Route>
      <Route path="/persona/scene/:id">{() => <AdminRoute component={PersonaSceneDetailPage} />}</Route>
      <Route path="/persona/scenes">{() => <AdminRoute component={PersonaScenesPage} />}</Route>
      <Route path="/persona/create">{() => <AdminRoute component={PersonaCreatePage} />}</Route>
      <Route path="/persona/:id">{() => <AdminRoute component={PersonaProfilePage} />}</Route>
      <Route path="/persona">{() => <AdminRoute component={PersonaDiscoveryPage} />}</Route>
      <Route path="/store" component={StorePage} />
      <Route path="/help" component={HelpPage} />
      <Route path="/privacy-policy" component={PrivacyPolicy} />
      <Route path="/about" component={AboutPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Suspense fallback={<PageLoader />}>
            <Switch>
              <Route path="/guest-demo" component={GuestDemoPage} />
              <Route path="/play/:token" component={PlayPage} />
              <Route path="/lms-play/:token" component={LmsPlayPage} />
              <Route component={ProtectedRouter} />
            </Switch>
          </Suspense>
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
