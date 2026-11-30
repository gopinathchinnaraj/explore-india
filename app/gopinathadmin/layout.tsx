import type { Metadata } from "next";
import { getAdminSession } from "@/lib/auth/server";
import prisma from "@/lib/db/prisma";
import AdminShell from "./AdminSidebar";
import { THEME_KEY } from "@/components/admin/theme";
import AdminLoginModal from "@/components/admin/AdminLoginModal";
import AdminAccessDenied from "@/components/admin/AdminAccessDenied";
import "./admin.css";
import "./admin-cms.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore India Admin",
  description: "Admin dashboard for managing tourism spots, photos, videos, reviews, and discovery.",
  robots: "noindex, nofollow",
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { authenticated, isAdmin, user, actor, permissions } = await getAdminSession();

  // 1. If visitor is not authenticated, show the minimal Explore India admin login popup
  if (!authenticated) {
    return <AdminLoginModal />;
  }

  // 2. If authenticated but not authorized as an ADMIN, show access denied
  if (!isAdmin || !actor) {
    return <AdminAccessDenied userEmail={user?.email} />;
  }

  // 3. Fully authenticated and authorized administrator — render dashboard
  const [discovered, pending, proposals, reports, submissions] = await Promise.all([
    prisma.spot.count({ where: { status: "DISCOVERED" } }).catch(() => 0),
    prisma.spot.count({ where: { status: "PENDING_REVIEW" } }).catch(() => 0),
    prisma.contentProposal.count({ where: { status: "PENDING" } }).catch(() => 0),
    prisma.userContentReport.count({ where: { status: "OPEN" } }).catch(() => 0),
    prisma.userSubmission.count({ where: { status: "OPEN" } }).catch(() => 0),
  ]);
  const badges = { discovery: discovered, approval: pending + proposals, feedback: reports + submissions };
  const me = { email: actor.email, name: actor.name, role: actor.role, permissions };

  // Applies the saved theme as soon as the shell is parsed, before hydration, to avoid a flash
  const themeBoot = `try{var t=localStorage.getItem("${THEME_KEY}");var el=document.querySelector(".adm");if(t&&el)el.setAttribute("data-theme",t)}catch(e){}`;

  return (
    <>
      <AdminShell user={user} me={me} badges={badges}>
        {children}
      </AdminShell>
      <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
    </>
  );
}
