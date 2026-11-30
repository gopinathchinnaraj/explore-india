"use client";

// Privacy-light analytics for the public site.
//   • no cookies, no IP storage, no user id — a random per-tab session id in sessionStorage
//   • honours Do Not Track and Global Privacy Control (nothing is sent)
//   • captures utm_* parameters once per session (first touch) and attaches them to events

import type { AnalyticsEventType } from "@/lib/admin/constants";

const SESSION_KEY = "ei_sid";
const UTM_KEY = "ei_utm";
const UTM_FIELDS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

type Utm = Partial<Record<(typeof UTM_FIELDS)[number], string>> & { referrerHost?: string };

function optedOut(): boolean {
  if (typeof navigator === "undefined") return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1" || nav.msDoNotTrack === "1";
}

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function sessionId(): string {
  const s = store();
  let id = s?.getItem(SESSION_KEY);
  if (!id) {
    id = crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
    s?.setItem(SESSION_KEY, id);
  }
  return id;
}

function utm(): Utm {
  try {
    return JSON.parse(store()?.getItem(UTM_KEY) || "{}") as Utm;
  } catch {
    return {};
  }
}

/** Read campaign parameters from the landing URL (first touch wins for the session). */
export function captureCampaign(): void {
  if (typeof window === "undefined") return;
  const s = store();
  if (!s || s.getItem(UTM_KEY)) return;
  const params = new URLSearchParams(window.location.search);
  const out: Utm = {};
  for (const f of UTM_FIELDS) {
    const v = params.get(f);
    if (v) out[f] = v.slice(0, 120);
  }
  try {
    const ref = document.referrer ? new URL(document.referrer).hostname : "";
    if (ref && ref !== window.location.hostname) out.referrerHost = ref.slice(0, 120);
  } catch {
    // ignore bad referrers
  }
  s.setItem(UTM_KEY, JSON.stringify(out));
}

export function track(eventType: AnalyticsEventType, data: { spotId?: number; destinationId?: number; value?: string } = {}): void {
  if (typeof window === "undefined" || optedOut()) return;
  try {
    const u = utm();
    const body = JSON.stringify({
      eventType,
      sessionId: sessionId(),
      path: window.location.pathname,
      spotId: data.spotId,
      destinationId: data.destinationId,
      value: data.value?.slice(0, 100),
      utmSource: u.utm_source,
      utmMedium: u.utm_medium,
      utmCampaign: u.utm_campaign,
      utmTerm: u.utm_term,
      utmContent: u.utm_content,
      referrerHost: u.referrerHost,
    });
    const blob = new Blob([body], { type: "application/json" });
    if (!navigator.sendBeacon?.("/api/events", blob)) {
      fetch("/api/events", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
    }
  } catch {
    // analytics must never break the page
  }
}
