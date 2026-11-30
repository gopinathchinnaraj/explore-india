"use client";

import { useState } from "react";
import { Bot, CircleAlert, CircleCheck, FileText, MessageSquareQuote, Tags, Info } from "lucide-react";
import { api, Spinner, useToast } from "../ui";

type Action = "describe" | "classify" | "summarize_reviews" | "quality_check";

interface QualityFinding {
  level: "error" | "warning" | "info";
  message: string;
}

const ACTIONS: Array<{ key: Action; label: string; hint: string; icon: typeof Bot }> = [
  { key: "describe", label: "Draft a description", hint: "Written only from the facts stored for this spot", icon: FileText },
  { key: "classify", label: "Suggest categories", hint: "From the name, description and type", icon: Tags },
  { key: "summarize_reviews", label: "Summarise reviews", hint: "Labelled as an AI summary on the site", icon: MessageSquareQuote },
  { key: "quality_check", label: "Check content quality", hint: "Spelling, gaps, claims that need a source", icon: CircleCheck },
];

export default function AiAssist({ spotId, canEdit, onChanged }: { spotId: number; canEdit: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<Action | null>(null);
  const [findings, setFindings] = useState<QualityFinding[] | null>(null);

  async function run(action: Action) {
    setBusy(action);
    try {
      const data = await api<{ message?: string; findings?: QualityFinding[] }>(`/api/admin/spots/${spotId}/ai`, { method: "POST", json: { action } });
      if (data.findings) setFindings(data.findings);
      if (data.message) toast(data.message);
      if (action !== "quality_check") onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "AI request failed", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-card">
      <div className="adm-card-head">
        <div>
          <h2 className="adm-h2">
            <Bot size={15} style={{ verticalAlign: -2 }} /> AI assist
          </h2>
          <div className="adm-row-sub">Suggestions go to “Suggested changes” for you to accept — nothing is published automatically.</div>
        </div>
      </div>
      <div className="adm-card-body adm-stack" style={{ gap: 8 }}>
        {ACTIONS.map((a) => {
          const Icon = a.icon;
          const disabled = busy !== null || (!canEdit && a.key !== "quality_check");
          return (
            <button key={a.key} className="adm-btn" style={{ justifyContent: "flex-start", height: "auto", padding: "8px 12px", textAlign: "left" }} disabled={disabled} onClick={() => run(a.key)}>
              {busy === a.key ? <Spinner size={14} /> : <Icon size={15} />}
              <span>
                <span style={{ display: "block", fontWeight: 600 }}>{a.label}</span>
                <span className="adm-row-sub">{a.hint}</span>
              </span>
            </button>
          );
        })}
        {findings && (
          <div className="adm-stack" style={{ gap: 6, marginTop: 4 }}>
            <div className="adm-label">Quality check</div>
            {findings.length === 0 && <div className="adm-check-row"><CircleCheck size={15} color="var(--ok)" /> No problems found</div>}
            {findings.map((f, i) => (
              <div key={i} className="adm-check-row" style={{ alignItems: "flex-start" }}>
                {f.level === "error" ? <CircleAlert size={15} color="var(--bad)" /> : f.level === "warning" ? <CircleAlert size={15} color="var(--warn)" /> : <Info size={15} color="var(--faint)" />}
                <span>{f.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
