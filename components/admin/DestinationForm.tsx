"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Save } from "lucide-react";
import { Spinner } from "./ui";
import { CategoryPicker, CharCount, Field, Section, Toggle, useCategories, useGeo } from "./forms";
import { slugify } from "@/lib/admin/slug";

const LocationPicker = dynamic(() => import("./LocationPicker"), { ssr: false, loading: () => <div className="adm-skel" style={{ height: 360, borderRadius: 10 }} /> });

export interface DestinationFormValues {
  name: string;
  slug: string;
  shortDescription: string;
  description: string;
  stateId: number | "";
  districtId: number | "";
  districtName: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  address: string;
  categoryIds: number[];
  isFeatured: boolean;
  coverImageUrl: string;
  seoTitle: string;
  seoDescription: string;
  canonicalUrl: string;
  socialImageUrl: string;
}

export const EMPTY_DESTINATION: DestinationFormValues = {
  name: "",
  slug: "",
  shortDescription: "",
  description: "",
  stateId: "",
  districtId: "",
  districtName: "",
  region: "",
  latitude: null,
  longitude: null,
  address: "",
  categoryIds: [],
  isFeatured: false,
  coverImageUrl: "",
  seoTitle: "",
  seoDescription: "",
  canonicalUrl: "",
  socialImageUrl: "",
};

export function destinationToForm(d: Record<string, unknown> & { categories?: Array<{ id: number }> }): DestinationFormValues {
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return {
    ...EMPTY_DESTINATION,
    name: s(d.name),
    slug: s(d.slug),
    shortDescription: s(d.shortDescription),
    description: s(d.description),
    stateId: typeof d.stateId === "number" ? d.stateId : "",
    districtId: typeof d.districtId === "number" ? d.districtId : "",
    region: s(d.region),
    latitude: typeof d.latitude === "number" ? d.latitude : null,
    longitude: typeof d.longitude === "number" ? d.longitude : null,
    address: s(d.address),
    categoryIds: (d.categories || []).map((c) => c.id).sort((a, b) => a - b),
    isFeatured: Boolean(d.isFeatured),
    coverImageUrl: s(d.coverImageUrl),
    seoTitle: s(d.seoTitle),
    seoDescription: s(d.seoDescription),
    canonicalUrl: s(d.canonicalUrl),
    socialImageUrl: s(d.socialImageUrl),
  };
}

export function destinationFormToBody(f: DestinationFormValues): Record<string, unknown> {
  const { districtName, districtId, ...rest } = f;
  return {
    ...rest,
    slug: f.slug.replace(/-+$/, "") || undefined,
    stateId: f.stateId === "" ? null : f.stateId,
    ...(districtName.trim() ? { districtName: districtName.trim() } : { districtId: districtId === "" ? null : districtId }),
  };
}

export default function DestinationForm({
  initial,
  mode,
  busy,
  fieldErrors = {},
  onSubmit,
  spots = [],
}: {
  initial: DestinationFormValues;
  mode: "create" | "edit";
  busy: boolean;
  fieldErrors?: Record<string, string>;
  onSubmit: (v: DestinationFormValues) => void;
  spots?: Array<{ name: string; latitude: number; longitude: number }>;
}) {
  const [f, setF] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(mode === "edit");
  const [newDistrict, setNewDistrict] = useState(false);
  const geo = useGeo();
  const categories = useCategories();
  const set = <K extends keyof DestinationFormValues>(k: K, v: DestinationFormValues[K]) => setF((x) => ({ ...x, [k]: v }));
  const dirty = useMemo(() => JSON.stringify(f) !== JSON.stringify(initial), [f, initial]);
  const err = (k: string) => fieldErrors[k];
  const states = geo?.states || [];
  const districts = (geo?.districts || []).filter((d) => d.stateId === f.stateId);
  const country = geo?.countries.find((c) => c.id === states.find((s) => s.id === f.stateId)?.countryId);


  return (
    <form className="adm-stack" onSubmit={(e) => (e.preventDefault(), onSubmit(f))}>
      <Section title="Basics" description="A destination is a broad travel area (Hampi, Coorg). Individual attractions are spots inside it.">
        <div className="adm-grid-2">
          <Field label="Destination name" error={err("name")}>
            <input className="adm-input" value={f.name} onChange={(e) => {
              const name = e.target.value;
              setF((x) => ({ ...x, name, slug: slugTouched ? x.slug : slugify(name).replace(/-+$/, "") }));
            }} placeholder="e.g. Chikmagalur" required autoFocus={mode === "create"} />
          </Field>
          <Field label="URL slug" error={err("slug")}>
            <input className="adm-input adm-mono" value={f.slug} onChange={(e) => (setSlugTouched(true), set("slug", slugify(e.target.value)))} />
          </Field>
        </div>
        <Field label="Short description" error={err("shortDescription")} hint={<CharCount value={f.shortDescription} max={300} />}>
          <input className="adm-input" value={f.shortDescription} onChange={(e) => set("shortDescription", e.target.value)} maxLength={300} />
        </Field>
        <Field label="Detailed description" error={err("description")}>
          <textarea className="adm-textarea" rows={7} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        <Field label="Categories" optional>
          <CategoryPicker value={f.categoryIds} onChange={(v) => set("categoryIds", v)} categories={categories} />
        </Field>
        <Toggle checked={f.isFeatured} onChange={(v) => set("isFeatured", v)} label="Featured destination" hint="Highlighted on the public map and in suggestions" />
      </Section>

      <Section title="Location">
        <div className="adm-grid-4">
          <Field label="Country">
            <input className="adm-input" value={country?.name || "India"} disabled />
          </Field>
          <Field label="State" error={err("stateId")}>
            <select className="adm-select" value={f.stateId} onChange={(e) => (setNewDistrict(false), setF((x) => ({ ...x, stateId: e.target.value ? Number(e.target.value) : "", districtId: "", districtName: "" })))} required>
              <option value="">Choose…</option>
              {states.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="District" optional error={err("districtId") || err("districtName")}>
            {newDistrict || (f.stateId && districts.length === 0) ? (
              <input className="adm-input" value={f.districtName} onChange={(e) => set("districtName", e.target.value)} placeholder="New district name" disabled={!f.stateId} />
            ) : (
              <select
                className="adm-select"
                value={f.districtId}
                disabled={!f.stateId}
                onChange={(e) => (e.target.value === "__new" ? (setNewDistrict(true), set("districtId", "")) : set("districtId", e.target.value ? Number(e.target.value) : ""))}
              >
                <option value="">Not set</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
                <option value="__new">+ Add a district…</option>
              </select>
            )}
          </Field>
          <Field label="City or region" optional error={err("region")}>
            <input className="adm-input" value={f.region} onChange={(e) => set("region", e.target.value)} />
          </Field>
        </div>
        {err("coordinates") && <div className="adm-alert bad">{err("coordinates")}</div>}
        <LocationPicker
          latitude={f.latitude}
          longitude={f.longitude}
          others={spots}
          onChange={(lat, lng) => setF((x) => ({ ...x, latitude: lat, longitude: lng }))}
          onAddress={(address, parts) => setF((x) => ({ ...x, address: x.address || address, region: x.region || parts.city || "" }))}
        />
        <Field label="Address / area" optional error={err("address")}>
          <input className="adm-input" value={f.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
      </Section>

      <Section title="SEO & sharing" description="Leave blank to use sensible defaults from the name and description.">
        <div className="adm-grid-2">
          <Field label="SEO title" optional error={err("seoTitle")} hint={<CharCount value={f.seoTitle} max={70} />}>
            <input className="adm-input" value={f.seoTitle} onChange={(e) => set("seoTitle", e.target.value)} placeholder={f.name ? `${f.name} travel guide | Explore India` : ""} />
          </Field>
          <Field label="Social sharing image" optional error={err("socialImageUrl")}>
            <input className="adm-input" value={f.socialImageUrl} onChange={(e) => set("socialImageUrl", e.target.value)} placeholder="Defaults to the cover image" />
          </Field>
        </div>
        <Field label="Meta description" optional error={err("seoDescription")} hint={<CharCount value={f.seoDescription} max={170} />}>
          <textarea className="adm-textarea" rows={2} value={f.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} placeholder={(f.shortDescription || f.description).slice(0, 160)} />
        </Field>
        <Field label="Canonical URL" optional error={err("canonicalUrl")}>
          <input className="adm-input" value={f.canonicalUrl} onChange={(e) => set("canonicalUrl", e.target.value)} />
        </Field>
      </Section>

      <div className="adm-sticky-actions">
        <span style={{ flex: 1 }} />
        {mode === "edit" && dirty && (
          <button type="button" className="adm-btn" onClick={() => setF(initial)} disabled={busy}>
            Discard changes
          </button>
        )}
        <button type="submit" className="adm-btn adm-btn-primary" disabled={busy || (mode === "edit" && !dirty)}>
          {busy ? <Spinner size={14} /> : <Save size={15} />} {mode === "create" ? "Save draft" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
