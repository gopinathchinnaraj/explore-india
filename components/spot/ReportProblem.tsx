"use client";

import { useEffect, useState } from "react";
import { Flag, LoaderCircle, X } from "lucide-react";
import { REPORT_TYPES } from "@/lib/admin/constants";

/** Small "Report a problem" link + dialog. Reports go to the admin; nothing changes until they review it. */
export default function ReportProblem({ spotId, destinationId, placeName }: { spotId?: number; destinationId?: number; placeName: string }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function send() {
    setState("sending");
    try {
      const res = await fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spotId, destinationId, reportType: type, message }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not send the report");
      setState("sent");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the report");
      setState("error");
    }
  }

  return (
    <>
      <button className="gs-link-btn gs-report-link" onClick={() => (setOpen(true), setState("idle"), setType(""), setMessage(""))}>
        <Flag size={12} /> Report a problem
      </button>
      {open && (
        <div className="gs-report-backdrop" onClick={() => setOpen(false)}>
          <div className="gs-report" role="dialog" aria-modal="true" aria-labelledby="gs-report-title" onClick={(e) => e.stopPropagation()}>
            <div className="gs-report-head">
              <h3 id="gs-report-title">Report a problem with {placeName}</h3>
              <button className="gs-icon-btn" onClick={() => setOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            {state === "sent" ? (
              <p className="gs-report-done">Thanks — our editors will check it. Reports don&apos;t change anything until they&apos;re reviewed.</p>
            ) : (
              <>
                <div className="gs-report-types" role="radiogroup" aria-label="What's wrong?">
                  {REPORT_TYPES.map(([k, label]) => (
                    <button key={k} role="radio" aria-checked={type === k} className={type === k ? "is-active" : ""} onClick={() => setType(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                <textarea className="gs-report-text" rows={3} maxLength={1000} placeholder="What should it say instead? (optional)" value={message} onChange={(e) => setMessage(e.target.value)} />
                {state === "error" && <div className="gs-trip-error">{error}</div>}
                <div className="gs-report-actions">
                  <span>Please don&apos;t include personal details.</span>
                  <button className="gs-btn gs-btn-primary" disabled={!type || state === "sending"} onClick={send}>
                    {state === "sending" && <LoaderCircle size={14} className="gs-spin" />} Send report
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
