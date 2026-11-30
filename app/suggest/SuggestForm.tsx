"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";

export default function SuggestForm() {
  const [f, setF] = useState({ name: "", destinationName: "", address: "", description: "", latitude: "", longitude: "" });
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/submissions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not send your suggestion");
      setState("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your suggestion");
      setState("idle");
    }
  }

  if (state === "sent")
    return (
      <div>
        <p style={{ color: "var(--ink-2)" }}>Thank you! We&apos;ll look into “{f.name}”. If it checks out, it will appear on the map.</p>
        <button className="gs-btn" onClick={() => (setF({ name: "", destinationName: "", address: "", description: "", latitude: "", longitude: "" }), setState("idle"))}>
          Suggest another place
        </button>
      </div>
    );

  return (
    <form onSubmit={send}>
      <label htmlFor="s-name">Place name</label>
      <input id="s-name" value={f.name} onChange={(e) => set("name", e.target.value)} required minLength={3} maxLength={160} />
      <label htmlFor="s-area">Nearest town or area</label>
      <input id="s-area" value={f.destinationName} onChange={(e) => set("destinationName", e.target.value)} placeholder="e.g. Chikmagalur" maxLength={160} />
      <label htmlFor="s-addr">Address or directions</label>
      <input id="s-addr" value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={300} />
      <label htmlFor="s-desc">What makes it worth visiting?</label>
      <textarea id="s-desc" rows={4} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={3000} />
      <div className="gs-suggest-row">
        <div>
          <label htmlFor="s-lat">Latitude (optional)</label>
          <input id="s-lat" value={f.latitude} onChange={(e) => set("latitude", e.target.value)} inputMode="decimal" placeholder="13.3161" />
        </div>
        <div>
          <label htmlFor="s-lng">Longitude (optional)</label>
          <input id="s-lng" value={f.longitude} onChange={(e) => set("longitude", e.target.value)} inputMode="decimal" placeholder="75.7720" />
        </div>
      </div>
      {error && <div className="gs-trip-error" style={{ marginTop: 12 }}>{error}</div>}
      <div className="gs-suggest-actions">
        <span style={{ fontSize: 12, color: "var(--muted)" }}>Please don&apos;t include personal details.</span>
        <button type="submit" className="gs-btn gs-btn-primary" disabled={state === "sending" || f.name.trim().length < 3}>
          {state === "sending" && <LoaderCircle size={14} className="gs-spin" />} Send suggestion
        </button>
      </div>
    </form>
  );
}
