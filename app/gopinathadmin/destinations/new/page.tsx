"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import DestinationForm, { destinationFormToBody, EMPTY_DESTINATION, type DestinationFormValues } from "@/components/admin/DestinationForm";
import { invalidateLookups, submitJson } from "@/components/admin/forms";
import { useToast } from "@/components/admin/ui";

export default function NewDestinationPage() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [last, setLast] = useState<DestinationFormValues>(EMPTY_DESTINATION);

  async function save(v: DestinationFormValues) {
    setBusy(true);
    setFields({});
    setLast(v);
    const res = await submitJson<{ destination: { id: number; name: string } }>("/api/admin/destinations", "POST", destinationFormToBody(v));
    setBusy(false);
    if (res.ok) {
      invalidateLookups();
      toast(`“${res.data.destination.name}” saved as a draft`);
      router.push(`/gopinathadmin/destinations/${res.data.destination.id}?tab=photos`);
    } else {
      setFields(res.fields || {});
      toast(res.error, "bad");
    }
  }

  return (
    <div className="adm-page" style={{ maxWidth: 1000 }}>
      <div className="adm-crumbs">
        <Link href="/gopinathadmin/destinations">Destinations</Link>
        <ChevronRight size={14} />
        <span style={{ color: "var(--text)" }}>New destination</span>
      </div>
      <div className="adm-page-head">
        <div>
          <h1 className="adm-h1">New destination</h1>
          <p className="adm-sub">Saved as a draft. It appears on the public site once it&apos;s approved.</p>
        </div>
      </div>
      <DestinationForm initial={last} mode="create" busy={busy} fieldErrors={fields} onSubmit={save} />
    </div>
  );
}
