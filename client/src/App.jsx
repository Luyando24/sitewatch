import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Layout from "./components/Layout";
import OfflineBanner from "./components/OfflineBanner";
import Landing from "./pages/Landing";
import Docs from "./pages/Docs";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Sites from "./pages/Sites";
import SiteDetail from "./pages/SiteDetail";
import Power from "./pages/Power";
import Fuel from "./pages/Fuel";
import Security from "./pages/Security";
import Cctv from "./pages/Cctv";
import Environment from "./pages/Environment";
import Commercial from "./pages/Commercial";
import Reports from "./pages/Reports";
import Assistant from "./pages/Assistant";
import AdminDemo from "./pages/AdminDemo";
import ControlCenter from "./pages/ControlCenter";
import Organizations from "./pages/Organizations";
import Users from "./pages/Users";
import AlertRouting from "./pages/AlertRouting";
import SystemSettings from "./pages/SystemSettings";

function PendingApproval() {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <img
            src="/photos/sitewatch360-logo-thick.svg"
            alt="SiteWatch 360 Logo"
            className="w-12 h-12 mx-auto mb-6"
          />
          <h1 className="text-xl font-bold text-gray-900">Account awaiting approval</h1>
          <p className="text-sm text-gray-500 mt-2">
            {user?.email} has been created. A platform owner must approve it before you can access the
            dashboard.
          </p>
        </div>
        <div className="card p-6">
          <button onClick={logout} className="w-full btn-secondary py-2.5 justify-center font-bold">
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

function PublicOnlyRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="h-screen flex items-center justify-center"><span className="text-gray-400 text-sm">Loading...</span></div>;
  // Pending accounts also land in the dashboard shell, which shows the
  // approval screen instead of the app.
  if (user) return <Navigate to="/dashboard" replace />;
  return children;
}

function PrivateRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="h-screen flex items-center justify-center"><span className="text-gray-400 text-sm">Loading...</span></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.approvalStatus === "pending") return <PendingApproval />;
  return children;
}

function AdminRoute({ children }) {
  const { user, loading, isAdmin } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.approvalStatus === "pending") return <Navigate to="/dashboard" replace />;
  if (!isAdmin) return <Navigate to="/dashboard" replace />;
  return children;
}

function AssistantRoute({ children }) {
  const { user, loading, isAssistant } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.approvalStatus === "pending") return <Navigate to="/dashboard" replace />;
  if (!isAssistant) return <Navigate to="/dashboard" replace />;
  return children;
}

function UserManagerRoute({ children }) {
  const { user, loading, canManageUsers } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.approvalStatus === "pending") return <Navigate to="/dashboard" replace />;
  if (!canManageUsers) return <Navigate to="/dashboard" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <OfflineBanner />
      <BrowserRouter>
        <Routes>
          {/* Public */}
          <Route path="/" element={<PublicOnlyRoute><Landing /></PublicOnlyRoute>} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/login" element={<PublicOnlyRoute><Login /></PublicOnlyRoute>} />

          {/* Standalone app window (opens in its own tab) */}
          <Route
            path="/dashboard/intelligence"
            element={<AssistantRoute><Assistant /></AssistantRoute>}
          />

          {/* Protected app */}
          <Route path="/dashboard" element={<PrivateRoute><Layout /></PrivateRoute>}>
            <Route index element={<Dashboard />} />
            <Route path="sites" element={<Sites />} />
            <Route path="sites/:id" element={<SiteDetail />} />
            <Route path="power" element={<Power />} />
            <Route path="fuel" element={<Fuel />} />
            <Route path="security" element={<Security />} />
            <Route path="cctv" element={<Cctv />} />
            <Route path="environment" element={<Environment />} />
            <Route path="commercial" element={<Commercial />} />
            <Route path="reports" element={<Reports />} />
            <Route path="users" element={<UserManagerRoute><Users /></UserManagerRoute>} />
            <Route path="alert-routing" element={<UserManagerRoute><AlertRouting /></UserManagerRoute>} />
            <Route path="orgs" element={<AdminRoute><Organizations /></AdminRoute>} />
            <Route path="system" element={<AdminRoute><SystemSettings /></AdminRoute>} />
            <Route path="control-center" element={<AdminRoute><ControlCenter /></AdminRoute>} />
            <Route path="admin" element={<AdminRoute><AdminDemo /></AdminRoute>} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
