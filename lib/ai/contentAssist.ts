// AI helpers for the admin CMS. Server-only.
//
// Rules (enforced in code and prompts):
//   • the model only sees facts already stored for the place — no browsing, no database access
//   • it must not add numbers, dates, prices, hours, ratings or claims that aren't in the input
//   • without an OpenAI key nothing is generated (no made-up fallback text)
//   • every output becomes a suggestion an admin accepts — never published directly

import OpenAI from "openai";

const MODEL = "gpt-4o-mini";
const client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

export class AiUnavailableError extends Error {
  constructor() {
    super("AI isn't configured — add OPENAI_API_KEY on the server to use AI assist.");
  }
}

export function isAiConfigured() {
  return client !== null;
}

async function complete(system: string, user: string, opts: { json?: boolean; maxTokens?: number; temperature?: number } = {}): Promise<string> {
  if (!client) throw new AiUnavailableError();
  const res = await client.chat.completions.create({
    model: MODEL,
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.maxTokens ?? 600,
    ...(opts.json ? { response_format: { type: "json_object" as const } } : {}),
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  return res.choices[0]?.message?.content?.trim() || "";
}

export interface SpotFacts {
  name: string;
  destination: string;
  state: string | null;
  categories: string[];
  shortDescription: string | null;
  description: string | null;
  address: string | null;
  bestTimeToVisit: string | null;
  openingHours: string | null;
  entryFee: string | null;
  howToReach: string | null;
  facts: Array<{ type: string; title: string | null; content: string }>;
}

function factSheet(f: SpotFacts): string {
  const lines = [
    `Name: ${f.name}`,
    `Destination: ${f.destination}${f.state ? `, ${f.state}` : ""}, India`,
    f.categories.length ? `Categories: ${f.categories.join(", ")}` : null,
    f.address ? `Address: ${f.address}` : null,
    f.shortDescription ? `Short description: ${f.shortDescription}` : null,
    f.description ? `Current description: ${f.description}` : null,
    f.bestTimeToVisit ? `Best time to visit: ${f.bestTimeToVisit}` : null,
    f.openingHours ? `Opening hours (verified): ${f.openingHours}` : null,
    f.entryFee ? `Entry fee (verified): ${f.entryFee}` : null,
    f.howToReach ? `How to reach: ${f.howToReach}` : null,
    ...f.facts.slice(0, 15).map((x) => `Fact (${x.type}${x.title ? `: ${x.title}` : ""}): ${x.content.slice(0, 600)}`),
  ];
  return lines.filter(Boolean).join("\n");
}

const GROUNDING = `Use ONLY the facts provided. Do not add any number, date, price, opening time, rating, distance, historical claim or name that is not in the facts. If the facts are too thin to write something useful, reply with exactly INSUFFICIENT.`;

export async function draftDescription(f: SpotFacts): Promise<string | null> {
  const out = await complete(
    `You write accurate, warm but plain travel descriptions for an India tourism site. ${GROUNDING}`,
    `Write a 90–140 word description of this place for visitors: what it is and what to expect. No headings, no lists, no marketing superlatives.\n\n${factSheet(f)}`,
    { maxTokens: 400 }
  );
  if (!out || /^INSUFFICIENT/i.test(out)) return null;
  return out.replace(/^["']|["']$/g, "");
}

export async function suggestCategories(f: SpotFacts, allowed: string[]): Promise<string[]> {
  const out = await complete(
    `You classify tourism places into a fixed list of categories. Respond with JSON {"categories": string[]} using only names from the allowed list. Choose 1–3. If unsure, return an empty list.`,
    `Allowed categories: ${allowed.join(", ")}\n\n${factSheet(f)}`,
    { json: true, maxTokens: 120, temperature: 0 }
  );
  try {
    const parsed = JSON.parse(out) as { categories?: unknown };
    const set = new Set(allowed.map((a) => a.toLowerCase()));
    return Array.isArray(parsed.categories) ? parsed.categories.map(String).filter((c) => set.has(c.toLowerCase())).slice(0, 3) : [];
  } catch {
    return [];
  }
}

export async function summarizeReviews(name: string, reviews: Array<{ rating: number | null; text: string }>): Promise<string | null> {
  const usable = reviews.filter((r) => r.text.trim().length > 20);
  if (usable.length < 3) return null; // too few genuine reviews to summarise honestly
  const sample = usable
    .slice(0, 20)
    .map((r) => `- ${r.rating ? `${r.rating}★ ` : ""}${r.text.slice(0, 300).replace(/\s+/g, " ")}`)
    .join("\n");
  const out = await complete(
    `You summarise visitor reviews for a travel site. Mention both positives and common complaints if present. Do not invent anything the reviews don't say. Never state an average rating. Write 2–3 sentences in plain English.`,
    `Reviews of ${name}:\n${sample}`,
    { maxTokens: 220 }
  );
  return out || null;
}

export interface QualityFinding {
  level: "error" | "warning" | "info";
  message: string;
}

export async function aiQualityFindings(f: SpotFacts): Promise<QualityFinding[]> {
  const out = await complete(
    `You review tourism content for quality before publication. Respond with JSON {"findings":[{"level":"error|warning|info","message":string}]}. Flag: spelling/grammar mistakes, claims that sound like facts but need a source, contradictions between fields, promotional exaggeration, and missing practical information. At most 8 findings. Be specific and brief.`,
    factSheet(f),
    { json: true, maxTokens: 500, temperature: 0 }
  );
  try {
    const parsed = JSON.parse(out) as { findings?: Array<{ level?: string; message?: string }> };
    return (parsed.findings || [])
      .filter((x) => typeof x.message === "string" && x.message.trim())
      .slice(0, 8)
      .map((x) => ({ level: x.level === "error" || x.level === "warning" ? x.level : "info", message: `AI: ${x.message!.trim()}` }));
  } catch {
    return [];
  }
}

const LANGUAGE_NAMES: Record<string, string> = { kn: "Kannada", hi: "Hindi", ta: "Tamil", te: "Telugu", ml: "Malayalam", en: "English" };

export async function translate(text: string, language: string): Promise<string> {
  const target = LANGUAGE_NAMES[language];
  if (!target) throw new Error("Unsupported language");
  const out = await complete(
    `You translate tourism content from English into ${target}. Translate faithfully: do not add, remove or embellish information. Keep place names recognisable (transliterate them). Keep numbers, times and prices exactly as written. Return only the translation.`,
    text,
    { maxTokens: Math.min(2000, Math.ceil(text.length * 1.5) + 100), temperature: 0 }
  );
  if (!out) throw new Error("The translation came back empty");
  return out;
}
