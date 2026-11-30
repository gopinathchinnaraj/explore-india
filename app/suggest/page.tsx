import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/server";
import SuggestForm from "./SuggestForm";
import "../explore.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Suggest a place | Explore India",
  description: "Know a place that belongs on the Explore India map? Tell us about it.",
  robots: "noindex",
};

export default async function SuggestPage() {
  const user = await getCurrentUser();
  return (
    <main className="gs-suggest">
      <div className="gs-suggest-card">
        <h1>Suggest a place</h1>
        <p>Know a temple, waterfall, viewpoint or hidden gem that isn&apos;t on the map? Tell us about it. Our editors check every suggestion before anything is published.</p>
        {user ? (
          <SuggestForm />
        ) : (
          <div className="gs-suggest-actions">
            <span>Please sign in so we can keep spam out.</span>
            <Link href="/auth/sign-in?redirectTo=/suggest" className="gs-btn gs-btn-primary">
              Sign in
            </Link>
          </div>
        )}
        <div style={{ marginTop: 18 }}>
          <Link href="/" className="gs-link-btn">
            ← Back to the map
          </Link>
        </div>
      </div>
    </main>
  );
}
