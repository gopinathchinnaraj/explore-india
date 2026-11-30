"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Save } from "lucide-react";
import { api, Spinner } from "./ui";
import { CategoryPicker, CharCount, Field, Section, Toggle, useCategories, useDestinations } from "./forms";
import { slugify } from "@/lib/admin/slug";
import type { PickerPoint } from "./LocationPicker";

const LocationPicker = dynamic(() => import("./LocationPicker"), { ssr: false, loading: () => <div className="adm-skel" style={{ height: 360, borderRadius: 10 }} /> });

export interface SpotFormValues {
  name: string;
  slug: string;
  destinationId: number | "";
  categoryIds: number[];
  shortDescription: string;
  description: string;
  latitude: number | null;
  longitude: number | null;
  address: string;
  city: string;
  district: string;
  entryFee: string;
  entryFeeVerified: boolean;
  openingHours: string;
  openingHoursVerified: boolean;
  bestTimeToVisit: string;
  visitDurationMinutes: string;
  accessibilityInfo: string;
  howToReach: string;
  contactPhone: string;
  contactEmail: string;
  website: string;
  isFeatured: boolean;
  seoTitle: string;
  seoDescription: string;
  canonicalUrl: string;
  socialImageUrl: string;
}

export const EMPTY_SPOT: SpotFormValues = {
  name: "",
  slug: "",
  destinationId: "",
  categoryIds: [],
  shortDescription: "",
  description: "",
  latitude: null,
  longitude: null,
  address: "",
  city: "",
  district: "",
  entryFee: "",
  entryFeeVerified: false,
  openingHours: "",
  openingHoursVerified: false,
  bestTimeToVisit: "",
  visitDurationMinutes: "",
  accessibilityInfo: "",
  howToReach: "",
  contactPhone: "",
  contactEmail: "",
  website: "",
  isFeatured: false,
  seoTitle: "",
  seoDescription: "",
  canonicalUrl: "",
  socialImageUrl: "",
};

type SpotLike = Partial<Record<keyof SpotFormValues, unknown>> & { categories?: Array<{ id: number }> };

export function spotToForm(s: SpotLike): SpotFormValues {
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return {
    ...EMPTY_SPOT,
    name: str(s.name),
    slug: str(s.slug),
    destinationId: typeof s.destinationId === "number" ? s.destinationId : "",
    categoryIds: (s.categories || []).map((c) => c.id).sort((a, b) => a - b),
    shortDescription: str(s.shortDescription),
    description: str(s.description),
    latitude: typeof s.latitude === "number" ? s.latitude : null,
    longitude: typeof s.longitude === "number" ? s.longitude : null,
    address: str(s.address),
    city: str(s.city),
    district: str(s.district),
    entryFee: str(s.entryFee),
    entryFeeVerified: Boolean(s.entryFeeVerified),
    openingHours: str(s.openingHours),
    openingHoursVerified: Boolean(s.openingHoursVerified),
    bestTimeToVisit: str(s.bestTimeToVisit),
    visitDurationMinutes: str(s.visitDurationMinutes),
    accessibilityInfo: str(s.accessibilityInfo),
    howToReach: str(s.howToReach),
    contactPhone: str(s.contactPhone),
    contactEmail: str(s.contactEmail),
    website: str(s.website),
    isFeatured: Boolean(s.isFeatured),
    seoTitle: str(s.seoTitle),
    seoDescription: str(s.seoDescription),
    canonicalUrl: str(s.canonicalUrl),
    socialImageUrl: str(s.socialImageUrl),
  };
}

export function formToBody(f: SpotFormValues): Record<string, unknown> {
  return {
    ...f,
    slug: f.slug.replace(/-+$/, "") || undefined,
    destinationId: f.destinationId === "" ? null : f.destinationId,
    visitDurationMinutes: f.visitDurationMinutes === "" ? null : Number(f.visitDurationMinutes),
  };
}

const DURATIONS = [
  ["30", "30 min"],
  ["60", "1 hour"],
  ["120", "2 hours"],
  ["180", "3 hours"],
  ["240", "Half day"],
  ["480", "Full day"],
];

export default function SpotForm({
  initial,
  mode,
  busy,
  fieldErrors = {},
  onSubmit,
  submitLabel,
  extraActions,
}: {
  initial: SpotFormValues;
  mode: "create" | "edit";
  busy: boolean;
  fieldErrors?: Record<string, string>;
  onSubmit: (values: SpotFormValues) => void;
  submitLabel?: string;
  extraActions?: React.ReactNode;
}) {
  const [f, setF] = useState<SpotFormValues>(initial);
  const [slugTouched, setSlugTouched] = useState(mode === "edit");
  const categories = useCategories();
  const destinations = useDestinations();
  const [others, setOthers] = useState<PickerPoint[]>([]);

  const set = <K extends keyof SpotFormValues>(k: K, v: SpotFormValues[K]) => setF((x) => ({ ...x, [k]: v }));
  const dirty = useMemo(() => JSON.stringify(f) !== JSON.stringify(initial), [f, initial]);
  const destination = destinations.find((d) => d.id === f.destinationId);


  // Show the destination's other spots on the map to help avoid duplicates
  useEffect(() => {
    if (!f.destinationId) return;
    let ignore = false;
    api<{ spots: Array<{ name: string; latitude: number; longitude: number; slug: string }> }>(`/api/admin/spots?destinationId=${f.destinationId}&limit=100&sort=name`)
      .then((d) => !ignore && setOthers(d.spots.filter((s) => s.slug !== initial.slug).map((s) => ({ name: s.name, latitude: s.latitude, longitude: s.longitude }))))
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [f.destinationId, initial.slug]);

  const err = (k: string) => fieldErrors[k];
  const seoTitleDefault = f.name ? `${f.name}${destination ? ` — ${destination.name}` : ""} | Explore India` : "";
  const seoDescDefault = (f.shortDescription || f.description).slice(0, 160);

  return (
    <form
      className="adm-stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(f);
      }}
    >
      <Section title="Basics">
        <div className="adm-grid-2">
          <Field label="Spot name" error={err("name")}>
            <input className="adm-input" value={f.name} onChange={(e) => {
              const name = e.target.value;
              setF((x) => ({ ...x, name, slug: slugTouched ? x.slug : slugify(name).replace(/-+$/, "") }));
            }} placeholder="e.g. Virupaksha Temple" required autoFocus={mode === "create"} />
          </Field>
          <Field label="URL slug" error={err("slug")} hint={f.slug ? `/?spot=${f.slug}` : "Generated from the name"}>
            <input
              className="adm-input adm-mono"
              value={f.slug}
              onChange={(e) => {
                setSlugTouched(true);
                set("slug", slugify(e.target.value));
              }}
            />
          </Field>
          <Field label="Destination" error={err("destinationId")} hint={destination?.state ? `${destination.state.name}, India` : "The broader area this attraction belongs to"}>
            <select className="adm-select" value={f.destinationId} onChange={(e) => set("destinationId", e.target.value ? Number(e.target.value) : "")} required>
              <option value="">Choose a destination…</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.status !== "APPROVED" ? ` (${d.status.toLowerCase().replace("_", " ")})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Featured" hint="Featured spots are highlighted on the public map">
            <Toggle checked={f.isFeatured} onChange={(v) => set("isFeatured", v)} label={f.isFeatured ? "Featured" : "Not featured"} />
          </Field>
        </div>
        <Field label="Categories" error={err("categoryIds")}>
          <CategoryPicker value={f.categoryIds} onChange={(v) => set("categoryIds", v)} categories={categories} />
        </Field>
        <Field label="Short description" error={err("shortDescription")} hint={<CharCount value={f.shortDescription} max={300} />}>
          <input className="adm-input" value={f.shortDescription} onChange={(e) => set("shortDescription", e.target.value)} placeholder="One line that sums the place up" maxLength={300} />
        </Field>
        <Field label="Detailed description" error={err("description")} hint="What it is, why visit, what to expect. Only write facts you have checked.">
          <textarea className="adm-textarea" rows={7} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
      </Section>

      <Section title="Location" description="Search, click the map or drag the pin. Country and state come from the destination.">
        {err("coordinates") && <div className="adm-alert bad">{err("coordinates")}</div>}
        <LocationPicker
          latitude={f.latitude}
          longitude={f.longitude}
          others={others}
          center={destination ? { latitude: destination.latitude, longitude: destination.longitude } : undefined}
          onChange={(lat, lng) => setF((x) => ({ ...x, latitude: lat, longitude: lng }))}
          onAddress={(address, parts) =>
            setF((x) => ({ ...x, address: x.address || address, city: x.city || parts.city || "", district: x.district || parts.district || "" }))
          }
        />
        <div className="adm-grid-3">
          <Field label="Address" optional error={err("address")} span>
            <input className="adm-input" value={f.address} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <Field label="City / town" optional error={err("city")}>
            <input className="adm-input" value={f.city} onChange={(e) => set("city", e.target.value)} />
          </Field>
          <Field label="District" optional error={err("district")}>
            <input className="adm-input" value={f.district} onChange={(e) => set("district", e.target.value)} />
          </Field>
          <Field label="State">
            <input className="adm-input" value={destination?.state?.name || ""} disabled placeholder="From destination" />
          </Field>
        </div>
      </Section>

      <Section title="Visiting information" description="Only fill in what you have verified. Unverified fees and hours are not shown publicly.">
        <div className="adm-grid-2">
          <Field label="Entry fee" optional error={err("entryFee")}>
            <input className="adm-input" value={f.entryFee} onChange={(e) => set("entryFee", e.target.value)} placeholder="e.g. ₹40 Indians, ₹600 foreigners" />
            <label className="adm-check" style={{ marginTop: 6 }}>
              <input type="checkbox" checked={f.entryFeeVerified} onChange={(e) => set("entryFeeVerified", e.target.checked)} disabled={!f.entryFee} /> Verified
            </label>
          </Field>
          <Field label="Opening hours" optional error={err("openingHours")}>
            <input className="adm-input" value={f.openingHours} onChange={(e) => set("openingHours", e.target.value)} placeholder="e.g. 6 am – 6 pm, closed Mondays" />
            <label className="adm-check" style={{ marginTop: 6 }}>
              <input type="checkbox" checked={f.openingHoursVerified} onChange={(e) => set("openingHoursVerified", e.target.checked)} disabled={!f.openingHours} /> Verified
            </label>
          </Field>
          <Field label="Best time to visit" optional error={err("bestTimeToVisit")}>
            <input className="adm-input" value={f.bestTimeToVisit} onChange={(e) => set("bestTimeToVisit", e.target.value)} placeholder="e.g. October to February, early morning" />
          </Field>
          <Field label="Recommended visit duration" optional error={err("visitDurationMinutes")}>
            <select className="adm-select" value={f.visitDurationMinutes} onChange={(e) => set("visitDurationMinutes", e.target.value)}>
              <option value="">Not set</option>
              {DURATIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
              {f.visitDurationMinutes && !DURATIONS.some(([v]) => v === f.visitDurationMinutes) && <option value={f.visitDurationMinutes}>{f.visitDurationMinutes} min</option>}
            </select>
          </Field>
        </div>
        <Field label="How to reach" optional error={err("howToReach")}>
          <textarea className="adm-textarea" rows={3} value={f.howToReach} onChange={(e) => set("howToReach", e.target.value)} placeholder="Nearest town, bus/rail station, road conditions, parking" />
        </Field>
        <Field label="Accessibility" optional error={err("accessibilityInfo")}>
          <textarea className="adm-textarea" rows={2} value={f.accessibilityInfo} onChange={(e) => set("accessibilityInfo", e.target.value)} placeholder="Steps, ramps, terrain, facilities" />
        </Field>
        <div className="adm-grid-3">
          <Field label="Phone" optional error={err("contactPhone")}>
            <input className="adm-input" value={f.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} inputMode="tel" />
          </Field>
          <Field label="Email" optional error={err("contactEmail")}>
            <input className="adm-input" value={f.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} type="email" />
          </Field>
          <Field label="Website" optional error={err("website")}>
            <input className="adm-input" value={f.website} onChange={(e) => set("website", e.target.value)} placeholder="https://" />
          </Field>
        </div>
      </Section>

      <Section title="SEO & sharing" description="Leave blank to use the defaults shown.">
        <div className="adm-grid-2">
          <Field label="SEO title" optional error={err("seoTitle")} hint={<CharCount value={f.seoTitle || seoTitleDefault} max={70} />}>
            <input className="adm-input" value={f.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} placeholder={seoTitleDefault} />
          </Field>
          <Field label="Social sharing image" optional error={err("socialImageUrl")} hint="Defaults to the cover photo">
            <input className="adm-input" value={f.socialImageUrl} onChange={(e) => set("socialImageUrl", e.target.value)} placeholder="https://" />
          </Field>
        </div>
        <Field label="Meta description" optional error={err("seoDescription")} hint={<CharCount value={f.seoDescription || seoDescDefault} max={170} />}>
          <textarea className="adm-textarea" rows={2} value={f.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} placeholder={seoDescDefault} />
        </Field>
        <Field label="Canonical URL" optional error={err("canonicalUrl")} hint="Only if this content is published elsewhere first">
          <input className="adm-input" value={f.canonicalUrl} onChange={(e) => set("canonicalUrl", e.target.value)} placeholder="https://" />
        </Field>
      </Section>

      <div className="adm-sticky-actions">
        {extraActions}
        <span style={{ flex: 1 }} />
        {mode === "edit" && dirty && (
          <button type="button" className="adm-btn" onClick={() => setF(initial)} disabled={busy}>
            Discard changes
          </button>
        )}
        <button type="submit" className="adm-btn adm-btn-primary" disabled={busy || (mode === "edit" && !dirty)}>
          {busy ? <Spinner size={14} /> : <Save size={15} />} {submitLabel || (mode === "create" ? "Save draft" : "Save changes")}
        </button>
      </div>
    </form>
  );
}
