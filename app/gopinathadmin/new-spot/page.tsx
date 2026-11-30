"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, ShieldAlert } from "lucide-react";
import SpotForm, { EMPTY_SPOT, formToBody, type SpotFormValues } from "@/components/admin/SpotForm";
import { DuplicateList } from "@/components/admin/RevisionList";
import { submitJson } from "@/components/admin/forms";
import { useAdmin } from "@/components/admin/AdminContext";
import { useToast } from "@/components/admin/ui";

type Dup = { id: number; name: string; status: string; destinationName: string; distanceMeters: number | null; reasons: string[]; confidence: number };

const STEPS = ["Details & location", "Photos", "Videos & reviews", "Nearby & facts", "Review & publish"];

export default function NewSpotPage() {
  const router = useRouter();
  const toast = useToast();
  const { can } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [duplicates, setDuplicates] = useState<Dup[]>([]);
  const [last, setLast] = useState<SpotFormValues | null>(null);
  const [formKey, setFormKey] = useState(0);

  async function save(values: SpotFormValues, confirmNotDuplicate = false, sendForReview = false) {
    setBusy(true);
    setFields({});
    setLast(values);
    const res = await submitJson<{ spot: { id: number; name: string } }>("/api/admin/spots", "POST", {
      ...formToBody(values),
      confirmNotDuplicate,
      status: sendForReview ? "PENDING_REVIEW" : "DRAFT",
    });
    setBusy(false);
    if (res.ok) {
      toast(`“${res.data.spot.name}” saved as a ${sendForReview ? "pending review" : "draft"} — now add photos`);
      router.push(`/gopinathadmin/spots/${res.data.spot.id}?tab=photos&setup=1`);
      return;
    }
    if (res.status === 409 && Array.isArray(res.data?.duplicates)) {
      setDuplicates(res.data.duplicates as Dup[]);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setFields(res.fields || {});
    toast(res.error, "bad");
  }

  if (!can("content.edit")) {
    return (
      <div className="adm-page">
        <div className="adm-alert warn">
          <ShieldAlert size={16} /> Your role can view content but not create spots.
        </div>
      </div>
    );
  }

  return (
    <div className="adm-page" style={{ maxWidth: 1000 }}>
      <div className="adm-crumbs">
        <Link href="/gopinathadmin/spots">Spots</Link>
        <ChevronRight size={14} />
        <span style={{ color: "var(--text)" }}>Add new spot</span>
      </div>
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">Add a new spot</h1>
          <p className="adm-sub">Create a complete tourism record by hand — no SerpApi needed. It&apos;s saved as a draft and stays private until it&apos;s approved.</p>
        </div>
      </div>

      <div className="adm-steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <span key={s} className={`adm-step ${i === 0 ? "is-active" : ""}`}>
            <b>{i + 1}</b> {s}
          </span>
        ))}
      </div>

      {duplicates.length > 0 && last && (
        <div className="adm-stack" style={{ marginBottom: 16 }}>
          <DuplicateList duplicates={duplicates} />
          <div className="adm-toolbar">
            <button className="adm-btn" onClick={() => setDuplicates([])}>
              Go back and edit
            </button>
            <button className="adm-btn adm-btn-primary" disabled={busy} onClick={() => save(last, true)}>
              It&apos;s a different place — save anyway
            </button>
          </div>
        </div>
      )}

      <SpotForm
        key={formKey}
        initial={last ?? EMPTY_SPOT}
        mode="create"
        busy={busy}
        fieldErrors={fields}
        onSubmit={(v) => save(v)}
        submitLabel="Save draft & continue"
        extraActions={
          <button
            type="button"
            className="adm-btn"
            disabled={busy}
            onClick={() => {
              setLast(null);
              setDuplicates([]);
              setFields({});
              setFormKey((k) => k + 1);
            }}
          >
            Clear form
          </button>
        }
      />
    </div>
  );
}
