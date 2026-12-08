import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { clearQueryCache } from "../lib/queryClient";
import {
  capabilitiesFor,
  modulesFor,
  roleDescription,
  roleLabel,
} from "../lib/roles";

const AuthContext = createContext(null);

const ADMIN_ROLES = ["admin", "super_admin"];

function roleFromUser(suUser) {
  const meta = suUser?.app_metadata || {};
  if (meta.role) return meta.role;
  if (Array.isArray(meta.roles) && meta.roles.length) return meta.roles[0];
  return "operator";
}

function mapSession(session) {
  if (!session?.user) return null;
  const suUser = session.user;
  const meta = suUser.app_metadata || {};
  return {
    id: suUser.id,
    email: suUser.email,
    name: suUser.user_metadata?.name || suUser.email?.split("@")[0] || "Operator",
    role: roleFromUser(suUser),
    orgId: meta.org_id || meta.orgId || null,
    orgName: meta.org_name || null,
    orgType: meta.org_type || null,
    approvalStatus: meta.approval_status || "approved",
    token: session.access_token,
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const persist = useCallback((mapped) => {
    if (mapped) {
      localStorage.setItem("sw360_user", JSON.stringify(mapped));
      localStorage.setItem("sw360_token", mapped.token);
    } else {
      localStorage.removeItem("sw360_user");
      localStorage.removeItem("sw360_token");
    }
    setUser(mapped);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      persist(mapSession(data.session));
      setLoading(false);
    });

    // Keep local state and the API token in sync with Supabase (incl. refreshes)
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // A different caller must never inherit the previous one's cached towers,
      // whether the session ended on purpose or through a dead refresh token.
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") clearQueryCache();
      persist(mapSession(session));
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [persist]);

  const login = async (email, password) => {
    if (!supabase) {
      throw new Error("Authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
    }
    if (!email || !password) throw new Error("Email and password required");

    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);

    const mapped = mapSession(data.session);
    if (mapped?.approvalStatus === "pending") {
      await supabase.auth.signOut();
      persist(null);
      throw new Error("Your account is awaiting approval by the platform owner.");
    }

    persist(mapped);
    return mapped;
  };

  const logout = async () => {
    if (supabase) await supabase.auth.signOut();
    await clearQueryCache();
    persist(null);
  };

  const isAdmin = ADMIN_ROLES.includes(user?.role);
  const isVendor = user?.role === "vendor";
  const isIsp = user?.role === "isp";
  const isOrgAdmin = user?.role === "org_admin";

  // What this role may see and do comes from the shared catalog, the same one
  // the API enforces. The client uses it for menus and guards; the server is
  // still the authority on every request.
  const modules = modulesFor(user?.role);
  const capabilities = capabilitiesFor(user?.role);
  const can = (capability) => Boolean(capabilities[capability]);
  const hasModule = (module) => modules.includes(module);

  const canManageUsers = can("manageUsers");
  const canManageAlertRouting = can("manageAlertRouting");

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        logout,
        isAdmin,
        isSuperAdmin: user?.role === "super_admin",
        isVendor,
        isIsp,
        isOrgAdmin,
        canManageUsers,
        canManageAlertRouting,
        isAssistant: can("useAssistant"),
        modules,
        capabilities,
        can,
        hasModule,
        roleLabel: roleLabel(user?.role),
        roleDescription: roleDescription(user?.role),
        orgName: user?.orgName || null,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
