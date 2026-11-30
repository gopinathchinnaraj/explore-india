"use client";

import { useEffect, useState } from "react";
import { Check, Minus, Plus, ShieldCheck, UserMinus, UserPlus, Users } from "lucide-react";
import { RequirePermission } from "@/components/admin/AdminContext";
import { api, ConfirmDialog, Empty, Loading, Spinner, timeAgo, useToast } from "@/components/admin/ui";
import { Field } from "@/components/admin/forms";
import { ADMIN_ROLES, PERMISSIONS, ROLE_DESCRIPTIONS, ROLE_LABELS, roleHas, type AdminRole } from "@/lib/admin/permissions";

interface U {
  id: number;
  email: string;
  name: string | null;
  role: AdminRole;
  isActive: boolean;
  authUserId: string | null;
  invitedBy: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  fromConfig: boolean;
}

const PERM_LABELS: Record<string, string> = {
  "admin.access": "Open the dashboard",
  "content.edit": "Create & edit content",
  "content.approve": "Approve & publish",
  "content.archive": "Archive & delete",
  "sync.run": "Use SerpApi credits",
  "analytics.view": "View analytics",
  "logs.view": "View activity log",
  "users.manage": "Manage users",
  "settings.manage": "Change settings",
};

export default function UsersPageGuarded() {
  return (
    <RequirePermission permission="users.manage">
      <UsersPage />
    </RequirePermission>
  );
}

function UsersPage() {
  const toast = useToast();
  const [data, setData] = useState<{ users: U[]; me: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [revoking, setRevoking] = useState<U | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    api<NonNullable<typeof data>>("/api/admin/users")
      .then(setData)
      .catch((e) => toast(e.message, "bad"));
  }, [version, toast]);

  async function patch(u: U, body: Record<string, unknown>, msg: string) {
    setBusy(u.id);
    try {
      await api(`/api/admin/users/${u.id}`, { method: "PATCH", json: body });
      toast(msg);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  async function revoke(u: U) {
    setBusy(u.id);
    try {
      await api(`/api/admin/users/${u.id}`, { method: "DELETE" });
      toast("Access revoked");
      setRevoking(null);
      reload();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Users & permissions</h1>
          <p className="adm-sub">Who can use the admin and what each role may do. Roles are enforced on the server for every action.</p>
        </div>
        <button className="adm-btn adm-btn-primary" onClick={() => setAdding(true)}>
          <UserPlus size={15} /> Give someone access
        </button>
      </div>

      <div className="adm-card" style={{ marginBottom: 16 }}>
        {!data ? (
          <Loading />
        ) : data.users.length === 0 ? (
          <Empty title="No admin users" icon={<Users size={20} />} />
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th className="adm-hide-sm">Signed in</th>
                  <th className="adm-hide-sm">Last seen</th>
                  <th>Access</th>
                  <th className="shrink" />
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id} style={u.isActive ? undefined : { opacity: 0.55 }}>
                    <td>
                      <div className="adm-row-title">
                        {u.name || u.email}
                        {u.email === data.me && <span className="adm-badge" style={{ marginLeft: 6 }}>You</span>}
                      </div>
                      <div className="adm-row-sub">
                        {u.name ? u.email : ""}
                        {u.fromConfig ? " · from ADMIN_EMAILS" : u.invitedBy ? ` · added by ${u.invitedBy}` : ""}
                      </div>
                    </td>
                    <td>
                      {u.fromConfig ? (
                        <span className="adm-badge brand">
                          <ShieldCheck size={11} /> {ROLE_LABELS.SUPER_ADMIN}
                        </span>
                      ) : (
                        <select className="adm-select" style={{ height: 32 }} value={u.role} disabled={busy === u.id || !u.isActive} onChange={(e) => patch(u, { role: e.target.value }, "Role updated")} aria-label={`Role for ${u.email}`}>
                          {ADMIN_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="adm-hide-sm">{u.authUserId ? <span className="adm-badge ok">Yes</span> : <span className="adm-badge warn">Not yet</span>}</td>
                    <td className="adm-hide-sm adm-muted">{u.lastSeenAt ? timeAgo(u.lastSeenAt) : "Never"}</td>
                    <td>{u.isActive ? <span className="adm-badge ok">Active</span> : <span className="adm-badge">Revoked</span>}</td>
                    <td>
                      {!u.fromConfig && u.email !== data.me && (
                        u.isActive ? (
                          <button className="adm-btn adm-btn-sm adm-btn-bad" disabled={busy === u.id} onClick={() => setRevoking(u)}>
                            <UserMinus size={13} /> Revoke
                          </button>
                        ) : (
                          <button className="adm-btn adm-btn-sm" disabled={busy === u.id} onClick={() => patch(u, { isActive: true }, "Access restored")}>
                            Restore
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="adm-card">
        <div className="adm-card-head">
          <h2 className="adm-h2">What each role can do</h2>
        </div>
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Permission</th>
                {ADMIN_ROLES.map((r) => (
                  <th key={r} style={{ textAlign: "center" }} title={ROLE_DESCRIPTIONS[r]}>
                    {ROLE_LABELS[r]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSIONS.map((p) => (
                <tr key={p}>
                  <td>{PERM_LABELS[p] || p}</td>
                  {ADMIN_ROLES.map((r) => (
                    <td key={r} style={{ textAlign: "center" }} aria-label={roleHas(r, p) ? "Allowed" : "Not allowed"}>
                      {roleHas(r, p) ? <Check size={15} color="var(--ok)" /> : <Minus size={15} color="var(--faint)" />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {adding && <AddUser onClose={() => setAdding(false)} onSaved={() => (setAdding(false), reload())} />}
      <ConfirmDialog open={revoking !== null} title={`Revoke access for ${revoking?.email}?`} tone="bad" confirmLabel="Revoke" busy={busy !== null} onCancel={() => setRevoking(null)} onConfirm={() => revoking && revoke(revoking)}>
        They keep their visitor account but can no longer open the admin. You can restore access later.
      </ConfirmDialog>
    </div>
  );
}

function AddUser({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ email: "", name: "", role: "CONTENT_EDITOR" as AdminRole });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api("/api/admin/users", { method: "POST", json: f });
      toast(`${f.email} can now use the admin once they sign in with a verified email`);
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed", "bad");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <div className="adm-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3 className="adm-modal-title">Give someone admin access</h3>
        <div className="adm-modal-body adm-stack" style={{ gap: 10 }}>
          <div className="adm-row-sub">They sign up or sign in on the site with this email. Access starts once their email is verified — no invitation email is sent, so tell them yourself.</div>
          <Field label="Email">
            <input className="adm-input" type="email" value={f.email} onChange={(e) => setF((x) => ({ ...x, email: e.target.value }))} autoFocus />
          </Field>
          <Field label="Name" optional>
            <input className="adm-input" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} />
          </Field>
          <Field label="Role" hint={ROLE_DESCRIPTIONS[f.role]}>
            <select className="adm-select" value={f.role} onChange={(e) => setF((x) => ({ ...x, role: e.target.value as AdminRole }))}>
              {ADMIN_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="adm-modal-actions">
          <button className="adm-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="adm-btn adm-btn-primary" onClick={save} disabled={busy || !f.email.includes("@")}>
            {busy ? <Spinner size={14} /> : <Plus size={14} />} Give access
          </button>
        </div>
      </div>
    </div>
  );
}
