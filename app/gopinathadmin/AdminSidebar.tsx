"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  MapPin,
  Telescope,
  RefreshCw,
  Globe,
  LogOut,
  Sun,
  Moon,
  Menu,
  Compass,
  Map as MapIcon,
  SquarePlus,
  Images,
  MessageSquare,
  Video,
  Tags,
  Navigation,
  ClipboardCheck,
  Flag,
  FileSpreadsheet,
  ChartLine,
  ScrollText,
  Users,
  Settings,
} from "lucide-react";
import { authClient } from "@/lib/auth/client";
import type { AuthUser } from "@/lib/auth/admin";
import { ToastProvider } from "@/components/admin/ui";
import { AdminProvider, type AdminMe } from "@/components/admin/AdminContext";
import { ROLE_LABELS, type Permission } from "@/lib/admin/permissions";

import { readTheme, subscribeTheme, writeTheme } from "@/components/admin/theme";

type NavItem = { href: string; label: string; icon: typeof MapPin; badge?: number; perm?: Permission; exact?: boolean };

export default function AdminShell({
  user,
  me,
  badges,
  children,
}: {
  user?: AuthUser | null;
  me: AdminMe;
  badges: { discovery: number; approval: number; feedback: number };
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "light" as const);
  const [navOpen, setNavOpen] = useState(false);

  function toggleTheme() {
    writeTheme(theme === "dark" ? "light" : "dark");
  }

  async function handleSignOut() {
    try {
      await authClient.signOut();
      router.push("/");
      router.refresh();
    } catch {
      router.replace("/");
    }
  }

  const groups: Array<{ label: string; items: NavItem[] }> = [
    { label: "Overview", items: [{ href: "/gopinathadmin", label: "Dashboard", icon: LayoutDashboard, exact: true }] },
    {
      label: "Content",
      items: [
        { href: "/gopinathadmin/destinations", label: "Destinations", icon: MapIcon },
        { href: "/gopinathadmin/spots", label: "Spots", icon: MapPin },
        { href: "/gopinathadmin/new-spot", label: "Add new spot", icon: SquarePlus, perm: "content.edit" },
        { href: "/gopinathadmin/photos", label: "Photos", icon: Images },
        { href: "/gopinathadmin/reviews", label: "Reviews", icon: MessageSquare },
        { href: "/gopinathadmin/videos", label: "Videos", icon: Video },
        { href: "/gopinathadmin/categories", label: "Categories", icon: Tags },
        { href: "/gopinathadmin/nearby", label: "Nearby places", icon: Navigation },
      ],
    },
    {
      label: "Workflow",
      items: [
        { href: "/gopinathadmin/approval", label: "Content approval", icon: ClipboardCheck, badge: badges.approval },
        { href: "/gopinathadmin/feedback", label: "Visitor feedback", icon: Flag, badge: badges.feedback },
        { href: "/gopinathadmin/discovery", label: "SerpApi discovery", icon: Telescope, badge: badges.discovery, perm: "sync.run" },
        { href: "/gopinathadmin/sync", label: "Data sync", icon: RefreshCw },
        { href: "/gopinathadmin/import", label: "Import & export", icon: FileSpreadsheet },
      ],
    },
    {
      label: "Insights",
      items: [
        { href: "/gopinathadmin/analytics", label: "UTM & analytics", icon: ChartLine, perm: "analytics.view" },
        { href: "/gopinathadmin/activity", label: "Activity log", icon: ScrollText, perm: "logs.view" },
      ],
    },
    {
      label: "Admin",
      items: [
        { href: "/gopinathadmin/users", label: "Users & permissions", icon: Users, perm: "users.manage" },
        { href: "/gopinathadmin/settings", label: "Settings", icon: Settings, perm: "settings.manage" },
      ],
    },
  ];
  const visible = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.perm || me.permissions.includes(i.perm)) }))
    .filter((g) => g.items.length);
  const isActive = (i: NavItem) => (i.exact ? pathname === i.href : pathname === i.href || pathname?.startsWith(i.href + "/"));
  const title = visible.flatMap((g) => g.items).find(isActive)?.label;

  return (
    <div className={`adm ${navOpen ? "nav-open" : ""}`} data-theme={theme} suppressHydrationWarning>
      <AdminProvider me={me}>
      <ToastProvider>
        <div className="adm-shell">
          <aside className="adm-sidebar">
            <div className="adm-brand">
              <div className="adm-brand-mark">
                <Compass size={19} />
              </div>
              <div>
                <div className="adm-brand-name">Explore India</div>
                <div className="adm-brand-sub">Content admin</div>
              </div>
            </div>

            <nav className="adm-nav">
              {visible.map((g) => (
                <div key={g.label} className="adm-nav-group">
                  <div className="adm-nav-label">{g.label}</div>
                  {g.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link key={item.href} href={item.href} className={`adm-nav-item ${isActive(item) ? "is-active" : ""}`} onClick={() => setNavOpen(false)}>
                        <Icon size={17} />
                        {item.label}
                        {item.badge ? <span className="adm-badge warn">{item.badge}</span> : null}
                      </Link>
                    );
                  })}
                </div>
              ))}
              <div className="adm-nav-label">Public</div>
              <a href="/" target="_blank" rel="noopener" className="adm-nav-item">
                <Globe size={17} />
                View live site
              </a>
            </nav>

            <div className="adm-sidebar-foot">
              {user && (
                <div className="adm-user">
                  <div className="adm-avatar">{(user.name?.[0] || user.email?.[0] || "A").toUpperCase()}</div>
                  <div style={{ minWidth: 0 }}>
                    <div className="adm-user-email" title={user.email || ""}>
                      {user.email}
                    </div>
                    <div className="adm-user-role">{ROLE_LABELS[me.role]}</div>
                  </div>
                </div>
              )}
              <div className="adm-foot-row">
                <button className="adm-btn adm-btn-sm" style={{ flex: 1 }} onClick={toggleTheme} title="Toggle theme">
                  {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
                  {theme === "dark" ? "Light" : "Dark"}
                </button>
                <button className="adm-btn adm-btn-sm" style={{ flex: 1 }} onClick={handleSignOut}>
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            </div>
          </aside>
          <div className="adm-scrim" onClick={() => setNavOpen(false)} />

          <main className="adm-main">
            <div className="adm-topbar">
              <button className="adm-btn adm-btn-ghost adm-icon-btn" onClick={() => setNavOpen(true)} aria-label="Open menu">
                <Menu size={18} />
              </button>
              <strong>{title || "Admin"}</strong>
            </div>
            {children}
          </main>
        </div>
      </ToastProvider>
      </AdminProvider>
    </div>
  );
}
