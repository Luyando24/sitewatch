import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

const ROLE_LABELS = {
  super_admin: "Platform Owner",
  admin: "Administrator",
  vendor: "Tower Operator",
  isp: "ISP Operator",
  org_admin: "Organization Admin",
  operator: "Operator",
};

const ORG_TYPE_LABELS = {
  platform: "platform",
  vendor: "vendor",
  isp: "ISP",
};

function rolesForOrgType(type) {
  if (type === "platform") return ["admin"];
  if (type === "isp") return ["isp", "org_admin"];
  return ["vendor", "org_admin"];
}

const fmtDate = (value) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "—";

export default function Users() {
  const { user, isSuperAdmin } = useAuth();
  const isPlatformManager = user?.role === "super_admin" || user?.role === "admin";

  const [users, setUsers] = useState([]);
  const [orgs, setOrgs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [orgFilter, setOrgFilter] = useState("");
  const [busyId, setBusyId] = useState(null);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newOrgId, setNewOrgId] = useState("");
  const [newRole, setNewRole] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getUsers(),
      isPlatformManager ? api.getOrganizations() : Promise.resolve([]),
    ])
      .then(([userRows, orgRows]) => {
        if (!active) return;
        setUsers(userRows || []);
        setOrgs(orgRows || []);
        if (!isPlatformManager) {
          setNewRole(rolesForOrgType(user?.orgType)[0]);
        }
      })
      .catch((err) => active && setError(err.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [isPlatformManager, user?.orgType]);

  const newOrg = isPlatformManager
    ? orgs.find((o) => o.id === newOrgId) || null
    : { id: user?.orgId, name: user?.orgName, type: user?.orgType };

  const newRoles = useMemo(
    () => (newOrg ? rolesForOrgType(newOrg.type) : []),
    [newOrg?.type]
  );

  // Platform administrators cannot mint other platform administrators; only
  // the platform owner can.
  const selectableOrgs = isSuperAdmin
    ? orgs
    : orgs.filter((o) => o.type !== "platform");

  const visibleUsers = useMemo(() => {
    if (!orgFilter) return users;
    return users.filter((u) => u.org_id === orgFilter);
  }, [users, orgFilter]);

  const canEditUser = (target) => {
    if (!target || target.id === user?.id) return false;
    if (["super_admin", "operator"].includes(target.role)) return false;
    if (target.role === "admin" && !isSuperAdmin) return false;
    if (!isPlatformManager && !(target.org_id && target.org_id === user?.orgId)) return false;
    return true;
  };

  const changeRole = async (target, role) => {
    if (role === target.role) return;
    setError("");
    setNotice("");
    setBusyId(target.id);
    try {
      const updated = await api.updateUser(target.id, { role });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setNotice(`${updated.name} is now ${ROLE_LABELS[updated.role] || updated.role}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const toggleActive = async (target) => {
    setError("");
    setNotice("");
    setBusyId(target.id);
    try {
      const active = target.status !== "active";
      const updated = await api.updateUser(target.id, { active });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setNotice(`${updated.name} ${active ? "reactivated" : "suspended"}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const approveUser = async (target) => {
    setError("");
    setNotice("");
    setBusyId(target.id);
    try {
      const updated = await api.updateUser(target.id, { approve: true });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setNotice(`${updated.name} approved and can now sign in.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const createAccount = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setCreating(true);
    try {
      const created = await api.createUser({
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
        ...(isPlatformManager ? { org_id: newOrgId } : {}),
      });
      setUsers((prev) => [...prev, created]);
      setNotice(`Account created for ${created.email}. Share the initial password with them securely.`);
      setNewName("");
      setNewEmail("");
      setNewPassword("");
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  if (loading) return <div className="p-8 text-sm text-slate-600">Loading users...</div>;

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div>
        <h1 className="page-title">Users &amp; roles</h1>
        <p className="page-sub">
          {isPlatformManager
            ? "Accounts across every organization on the platform"
            : `People with access to ${user?.orgName || "your organization"}`}
        </p>
      </div>

      {error && (
        <div className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{error}</div>
      )}
      {notice && (
        <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        {/* Directory */}
        <div className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h2 className="card-title">Directory</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {visibleUsers.length} {visibleUsers.length === 1 ? "account" : "accounts"}
              </p>
            </div>
            {isPlatformManager && (
              <select
                value={orgFilter}
                onChange={(e) => setOrgFilter(e.target.value)}
                aria-label="Filter by organization"
                className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 text-slate-600 bg-white focus:outline-none focus:ring-2 focus:ring-slate-300"
              >
                <option value="">All organizations</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            )}
          </div>

          {visibleUsers.length === 0 ? (
            <p className="px-5 py-8 text-xs text-slate-500">
              No accounts to show. Add the first account on the right.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleUsers.map((u) => {
                const editable = canEditUser(u);
                const roleOptions = rolesForOrgType(u.org_type);
                const busy = busyId === u.id;
                const pending = u.approval_status === "pending";
                return (
                  <div key={u.id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="w-8 h-8 rounded-md bg-slate-900 text-white text-xs font-medium flex items-center justify-center flex-shrink-0">
                        {u.name?.[0]?.toUpperCase() || "?"}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium text-slate-900 truncate">{u.name}</p>
                          {u.status === "suspended" && (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-600 flex-shrink-0">
                              <span className="status-lamp bg-red-500" />
                              Suspended
                            </span>
                          )}
                          {pending && (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-600 flex-shrink-0">
                              <span className="status-lamp bg-amber-500" />
                              Pending approval
                            </span>
                          )}
                          {u.id === user?.id && (
                            <span className="text-[11px] text-slate-400 flex-shrink-0">You</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 truncate">
                          {u.email}
                          {isPlatformManager ? ` · ${u.org_name || "Platform"}` : ""}
                          <span className="text-slate-400">
                            {" · "}
                            {u.last_sign_in_at ? `Last seen ${fmtDate(u.last_sign_in_at)}` : "Never signed in"}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 sm:flex-shrink-0">
                      {pending ? (
                        <>
                          <span className="w-32 text-xs font-medium text-slate-600">
                            {ROLE_LABELS[u.role] || u.role}
                          </span>
                          {isSuperAdmin ? (
                            <button
                              onClick={() => approveUser(u)}
                              disabled={busy}
                              className="text-xs px-3 py-1.5 rounded-lg font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition-colors disabled:opacity-50"
                            >
                              {busy ? "Approving..." : "Approve"}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">Awaiting owner approval</span>
                          )}
                        </>
                      ) : (
                        <>
                          {editable && roleOptions.length > 1 ? (
                            <select
                              value={u.role}
                              onChange={(e) => changeRole(u, e.target.value)}
                              disabled={busy}
                              aria-label={`Role for ${u.email}`}
                              className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:opacity-50"
                            >
                              {roleOptions.map((role) => (
                                <option key={role} value={role}>{ROLE_LABELS[role] || role}</option>
                              ))}
                            </select>
                          ) : (
                            <span className="w-32 text-xs font-medium text-slate-600">
                              {ROLE_LABELS[u.role] || u.role}
                            </span>
                          )}

                          {editable ? (
                            <button
                              onClick={() => toggleActive(u)}
                              disabled={busy}
                              className={`text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 ${
                                u.status === "active"
                                  ? "text-slate-600 hover:bg-slate-100"
                                  : "text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                              }`}
                            >
                              {busy ? "Saving..." : u.status === "active" ? "Suspend" : "Reactivate"}
                            </button>
                          ) : (
                            <span className="w-16" />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Add account */}
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Add a user</h2>
          </div>
          <div className="card-body space-y-3">
            <p className="text-xs text-slate-500">
              Set an initial password and share it with them securely. They can change it after
              signing in.
            </p>

            {!isPlatformManager && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="text-[11px] text-slate-500">Organization</p>
                <p className="text-sm font-medium text-slate-800 mt-0.5">{user?.orgName || user?.orgId}</p>
              </div>
            )}

            <form onSubmit={createAccount} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="new-name">
                  Full name
                </label>
                <input
                  id="new-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Amara Phiri"
                  required
                  className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="new-email">
                  Email address
                </label>
                <input
                  id="new-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="new.user@company.com"
                  required
                  className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
              </div>

              {isPlatformManager && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="new-org">
                    Organization
                  </label>
                  <select
                    id="new-org"
                    value={newOrgId}
                    onChange={(e) => {
                      const orgId = e.target.value;
                      setNewOrgId(orgId);
                      const org = orgs.find((o) => o.id === orgId);
                      setNewRole(org ? rolesForOrgType(org.type)[0] : "");
                    }}
                    required
                    className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300"
                  >
                    <option value="">Select organization</option>
                    {selectableOrgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} · {ORG_TYPE_LABELS[o.type] || o.type}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="new-role">
                  Role
                </label>
                <select
                  id="new-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  disabled={newRoles.length === 0}
                  required
                  className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:opacity-60"
                >
                  {newRoles.length ? (
                    newRoles.map((role) => (
                      <option key={role} value={role}>{ROLE_LABELS[role] || role}</option>
                    ))
                  ) : (
                    <option value="">Select organization first</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="new-password">
                  Initial password
                </label>
                <input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  minLength={8}
                  autoComplete="new-password"
                  required
                  className="w-full text-sm border border-slate-200 rounded-lg px-2.5 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
              </div>

              <button
                type="submit"
                disabled={creating || !newRoles.length}
                className="w-full btn-primary py-2 justify-center text-xs disabled:opacity-50"
              >
                {creating ? "Creating..." : "Create account"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
