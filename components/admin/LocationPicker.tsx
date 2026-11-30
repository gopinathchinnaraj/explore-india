"use client";

// Map-based location picker for admin forms. Uses the same MapLibre + MapTiler setup
// as the public map (components/map/MapView.tsx) — no extra map library.
//   • search a place (MapTiler geocoding, India only)
//   • click the map to drop the pin, drag the pin to adjust
//   • edit latitude / longitude directly

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MLMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Search, MapPin, Crosshair, X } from "lucide-react";
import { Spinner } from "./ui";

maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

const KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY;
const STYLE = KEY ? `https://api.maptiler.com/maps/streets-v2/style.json?key=${KEY}` : "https://demotiles.maplibre.org/style.json";
const HYBRID = KEY ? `https://api.maptiler.com/maps/hybrid/style.json?key=${KEY}` : STYLE;
const INDIA_CENTER: [number, number] = [78.9629, 22.5937];

interface GeoResult {
  id: string;
  place_name: string;
  center: [number, number];
}

export interface PickerPoint {
  latitude: number;
  longitude: number;
  name: string;
}

export default function LocationPicker({
  latitude,
  longitude,
  onChange,
  onAddress,
  others = [],
  center,
  height = 360,
}: {
  latitude: number | null;
  longitude: number | null;
  onChange: (lat: number, lng: number) => void;
  /** Called with a suggested address from the search result or reverse geocoding */
  onAddress?: (address: string, parts: { city?: string; district?: string; state?: string }) => void;
  /** Existing places to show for context (helps avoid duplicates) */
  others?: PickerPoint[];
  /** Where to look when no pin is set yet (e.g. the chosen destination) */
  center?: { latitude: number; longitude: number };
  height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const otherMarkers = useRef<Marker[]>([]);
  const onChangeRef = useRef(onChange);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [suggested, setSuggested] = useState<{ address: string; parts: { city?: string; district?: string; state?: string } } | null>(null);
  const [satellite, setSatellite] = useState(false);
  const [latText, setLatText] = useState(latitude?.toFixed(6) ?? "");
  const [lngText, setLngText] = useState(longitude?.toFixed(6) ?? "");

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Keep the text inputs in sync when the value changes from outside (search, drag, parent)
  const [prevPoint, setPrevPoint] = useState({ latitude, longitude });
  if (prevPoint.latitude !== latitude || prevPoint.longitude !== longitude) {
    setPrevPoint({ latitude, longitude });
    setLatText(latitude != null ? latitude.toFixed(6) : "");
    setLngText(longitude != null ? longitude.toFixed(6) : "");
  }

  async function reverseGeocode(lat: number, lng: number) {
    if (!KEY || !onAddress) return;
    try {
      const res = await fetch(`https://api.maptiler.com/geocoding/${lng},${lat}.json?key=${KEY}&language=en&limit=1`);
      const data = await res.json();
      const f = data.features?.[0];
      if (!f) return;
      const ctx: Array<{ id: string; text: string }> = f.context || [];
      const find = (p: string) => ctx.find((c) => c.id.startsWith(p))?.text;
      setSuggested({ address: f.place_name, parts: { city: find("municipality") || find("place") || find("locality"), district: find("county") || find("subregion"), state: find("region") } });
    } catch {
      // address suggestions are optional
    }
  }

  function placeMarker(lat: number, lng: number, opts: { fly?: boolean; emit?: boolean } = {}) {
    const m = map.current;
    if (!m) return;
    if (!marker.current) {
      const el = document.createElement("div");
      el.className = "adm-pin";
      marker.current = new maplibregl.Marker({ element: el, draggable: true, anchor: "bottom" }).setLngLat([lng, lat]).addTo(m);
      marker.current.on("dragend", () => {
        const p = marker.current!.getLngLat();
        onChangeRef.current(round(p.lat), round(p.lng));
        reverseGeocode(p.lat, p.lng);
      });
    } else {
      marker.current.setLngLat([lng, lat]);
    }
    if (opts.fly) m.flyTo({ center: [lng, lat], zoom: Math.max(m.getZoom(), 14), speed: 1.6 });
    if (opts.emit) onChangeRef.current(round(lat), round(lng));
  }

  // Create the map once
  useEffect(() => {
    if (!box.current || map.current) return;
    const hasPoint = latitude != null && longitude != null;
    const m = new maplibregl.Map({
      container: box.current,
      style: STYLE,
      center: hasPoint ? [longitude!, latitude!] : INDIA_CENTER,
      zoom: hasPoint ? 14 : 4,
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.on("click", (e) => {
      placeMarker(e.lngLat.lat, e.lngLat.lng, { emit: true });
      reverseGeocode(e.lngLat.lat, e.lngLat.lng);
    });
    m.getCanvas().style.cursor = "crosshair";
    map.current = m;
    if (hasPoint) m.once("load", () => placeMarker(latitude!, longitude!));
    return () => {
      m.remove();
      map.current = null;
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow external coordinate changes
  useEffect(() => {
    if (!map.current || latitude == null || longitude == null) return;
    const cur = marker.current?.getLngLat();
    if (cur && Math.abs(cur.lat - latitude) < 1e-7 && Math.abs(cur.lng - longitude) < 1e-7) return;
    placeMarker(latitude, longitude, { fly: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latitude, longitude]);

  // Context markers for existing places
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    otherMarkers.current.forEach((mk) => mk.remove());
    otherMarkers.current = others.slice(0, 300).map((o) => {
      const el = document.createElement("div");
      el.className = "adm-pin-other";
      el.title = o.name;
      return new maplibregl.Marker({ element: el }).setLngLat([o.longitude, o.latitude]).addTo(m);
    });
  }, [others]);

  useEffect(() => {
    map.current?.setStyle(satellite ? HYBRID : STYLE);
  }, [satellite]);

  // No pin yet: look at the suggested area
  useEffect(() => {
    if (!map.current || !center || marker.current) return;
    map.current.flyTo({ center: [center.longitude, center.latitude], zoom: 11, speed: 1.6 });
  }, [center?.latitude, center?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced place search
  useEffect(() => {
    if (!KEY || query.trim().length < 3) return;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`https://api.maptiler.com/geocoding/${encodeURIComponent(query.trim())}.json?key=${KEY}&country=in&language=en&limit=6`);
        const data = await res.json();
        setResults((data.features || []).map((f: GeoResult) => ({ id: f.id, place_name: f.place_name, center: f.center })));
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query]);

  const shownResults = query.trim().length >= 3 ? results : [];

  function choose(r: GeoResult) {
    setResults([]);
    setQuery(r.place_name);
    placeMarker(r.center[1], r.center[0], { fly: true, emit: true });
    reverseGeocode(r.center[1], r.center[0]);
  }

  function applyTyped() {
    const lat = Number(latText);
    const lng = Number(lngText);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && latText && lngText) {
      placeMarker(lat, lng, { fly: true, emit: true });
    }
  }

  return (
    <div className="adm-picker">
      <div className="adm-picker-search">
        <div className="adm-input-icon" style={{ flex: 1 }}>
          <Search size={15} />
          <input
            className="adm-input"
            placeholder={KEY ? "Search for a place, e.g. Hampi Bazaar" : "Place search needs NEXT_PUBLIC_MAPTILER_KEY — click the map instead"}
            value={query}
            disabled={!KEY}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (shownResults[0]) choose(shownResults[0]);
              }
            }}
          />
          {searching && <Spinner size={14} />}
        </div>
        <button type="button" className={`adm-btn ${satellite ? "adm-btn-primary" : ""}`} onClick={() => setSatellite((s) => !s)} title="Toggle satellite view">
          Satellite
        </button>
        {shownResults.length > 0 && (
          <div className="adm-dropdown adm-picker-results">
            {shownResults.map((r) => (
              <button type="button" key={r.id} className="adm-dropdown-item" onClick={() => choose(r)}>
                <MapPin size={14} /> {r.place_name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div ref={box} className="adm-picker-map" style={{ height }} />
      <div className="adm-picker-foot">
        <div className="adm-picker-coords">
          <label>
            Lat
            <input className="adm-input adm-mono" value={latText} onChange={(e) => setLatText(e.target.value)} onBlur={applyTyped} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), applyTyped())} inputMode="decimal" />
          </label>
          <label>
            Lng
            <input className="adm-input adm-mono" value={lngText} onChange={(e) => setLngText(e.target.value)} onBlur={applyTyped} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), applyTyped())} inputMode="decimal" />
          </label>
        </div>
        <span className="adm-row-sub">
          <Crosshair size={12} style={{ verticalAlign: -2 }} /> Click the map or drag the pin to set the exact spot
        </span>
      </div>
      {suggested && onAddress && (
        <div className="adm-alert" style={{ marginTop: 8 }}>
          <MapPin size={15} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="adm-row-sub">Address at this point</div>
            <div style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{suggested.address}</div>
          </div>
          <button type="button" className="adm-btn adm-btn-sm" onClick={() => (onAddress(suggested.address, suggested.parts), setSuggested(null))}>
            Use address
          </button>
          <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm adm-icon-btn" onClick={() => setSuggested(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
