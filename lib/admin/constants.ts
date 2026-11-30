// Shared enums for admin + public code. Client-safe.

export const SOURCE_TYPES = ["MANUAL", "SERPAPI", "AI_GENERATED", "USER_SUBMITTED", "YOUTUBE_API", "OTHER"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const SOURCE_LABELS: Record<string, string> = {
  MANUAL: "Manual",
  SERPAPI: "SerpApi",
  GOOGLE_MAPS: "Google Maps",
  AI_GENERATED: "AI generated",
  AI_DISCOVERED: "AI discovered",
  USER_SUBMITTED: "Visitor",
  YOUTUBE_API: "YouTube",
  CURATED: "Curated",
  OTHER: "Other",
};

export const FACT_TYPES = ["important_fact", "history", "tips", "travel_info", "safety", "things_to_do", "best_time", "food", "other"] as const;
export const FACT_LABELS: Record<string, string> = {
  important_fact: "Important fact",
  history: "History",
  tips: "Tip",
  travel_info: "Travel information",
  safety: "Safety",
  things_to_do: "Things to do",
  best_time: "Best time",
  food: "Food",
  other: "Other",
  ai_summary: "AI summary",
  ai_review_summary: "AI review summary",
};

export const VIDEO_TYPES = [
  ["TRAVEL_GUIDE", "Travel guide"],
  ["DOCUMENTARY", "Documentary"],
  ["HISTORY", "History"],
  ["VLOG", "Vlog"],
  ["WALKING_TOUR", "Walking tour"],
  ["SHORT", "Short"],
  ["OTHER", "Other"],
] as const;

export const REVIEW_TYPES = ["VISITOR", "EXTERNAL", "EDITORIAL", "AI_SUMMARY"] as const;
export const REVIEW_TYPE_LABELS: Record<string, string> = {
  VISITOR: "Visitor review",
  EXTERNAL: "External review",
  EDITORIAL: "Editor's note",
  AI_SUMMARY: "AI summary",
};

export const REPORT_TYPES = [
  ["INCORRECT_LOCATION", "Incorrect location"],
  ["INCORRECT_HOURS", "Incorrect opening hours"],
  ["WRONG_INFO", "Wrong information"],
  ["BROKEN_VIDEO", "Broken video"],
  ["INAPPROPRIATE_IMAGE", "Inappropriate image"],
  ["DUPLICATE", "Duplicate place"],
  ["OUTDATED", "Outdated details"],
  ["OTHER", "Something else"],
] as const;
export type ReportType = (typeof REPORT_TYPES)[number][0];

export const LANGUAGES = [
  ["en", "English"],
  ["kn", "Kannada"],
  ["hi", "Hindi"],
  ["ta", "Tamil"],
  ["te", "Telugu"],
  ["ml", "Malayalam"],
] as const;
export type LanguageCode = (typeof LANGUAGES)[number][0];
export const TRANSLATABLE_FIELDS = ["name", "shortDescription", "description", "howToReach", "accessibilityInfo", "bestTimeToVisit", "openingHours", "entryFee"] as const;

export const ANALYTICS_EVENTS = [
  "landing",
  "destination_view",
  "spot_view",
  "marker_click",
  "search",
  "video_click",
  "ai_query",
  "trip_add",
  "itinerary_create",
] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENTS)[number];
export const ANALYTICS_EVENT_LABELS: Record<string, string> = {
  landing: "Visits",
  destination_view: "Destination views",
  spot_view: "Spot views",
  marker_click: "Map marker clicks",
  search: "Searches",
  video_click: "Video clicks",
  ai_query: "AI assistant questions",
  trip_add: "Saved to trip",
  itinerary_create: "Itineraries created",
};
