import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { BusyBanner } from "./components/BusyBanner";
import { Layout } from "./components/Layout";
import { Button, LoadError, Loading } from "./components/ui";
import { useI18n } from "./lib/i18n";
import { useSession } from "./lib/session";
import { BusinessPage } from "./pages/BusinessPage";
import { DashboardPage } from "./pages/DashboardPage";
import { GrowthPage } from "./pages/GrowthPage";
import { LoginPage } from "./pages/LoginPage";
import { PracticePage } from "./pages/PracticePage";
import { ProfilePage } from "./pages/ProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { SchemesPage } from "./pages/SchemesPage";

function Private({ children }: { children: ReactNode }) {
  const { token, me, loading, failed, refresh, signOut } = useSession();
  const { t } = useI18n();
  const loc = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!me && failed && !loading)
    return (
      <main className="mx-auto flex max-w-md flex-col gap-3 p-4">
        <LoadError onRetry={() => void refresh().catch(() => {})} />
        <Button variant="secondary" onClick={signOut}>
          {t("nav.logout")}
        </Button>
      </main>
    );
  if (loading || !me) return <div className="mx-auto max-w-3xl p-4"><Loading /></div>;
  return <Layout>{children}</Layout>;
}

export default function App() {
  return (
    <>
    <BusyBanner />
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<Private><DashboardPage /></Private>} />
      <Route path="/register" element={<Private><RegisterPage /></Private>} />
      <Route path="/schemes" element={<Private><SchemesPage /></Private>} />
      <Route path="/business" element={<Private><BusinessPage /></Private>} />
      <Route path="/growth" element={<Private><GrowthPage /></Private>} />
      <Route path="/practice" element={<Private><PracticePage /></Private>} />
      <Route path="/profile" element={<Private><ProfilePage /></Private>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
