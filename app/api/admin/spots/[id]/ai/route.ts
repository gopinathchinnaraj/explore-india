// POST /api/admin/spots/[id]/ai — { action: "describe" | "classify" | "summarize_reviews" | "quality_check" }
// AI output never changes the spot directly: it becomes a suggestion (ContentProposal, source AI_GENERATED)
// that an admin accepts or dismisses. The quality check only returns findings.
// Admin-only (content.edit; quality_check needs admin.access)

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { bad, json, readJson, routeId, serverError } from "@/lib/admin/http";
import { proposeChange } from "@/lib/admin/proposals";
import { logActivity } from "@/lib/admin/activity";
import { validateSpotForApproval } from "@/lib/admin/quality";
import { loadSpotFacts } from "@/lib/admin/spotFacts";
import { aiQualityFindings, AiUnavailableError, draftDescription, isAiConfigured, suggestCategories, summarizeReviews, type QualityFinding } from "@/lib/ai/contentAssist";
import { clientKey, rateLimit } from "@/lib/rateLimit";

export const maxDuration = 60;

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJson(request);
  const action = body.action;
  if (!["describe", "classify", "summarize_reviews", "quality_check"].includes(String(action))) return bad("Unknown action");
  const guard = await requireAdminApi(action === "quality_check" ? "admin.access" : "content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  if (!rateLimit(clientKey(request, `ai:${guard.actor.email}`), 30, 60 * 60_000)) return bad("AI limit reached — try again in a while", 429);

  try {
    const facts = await loadSpotFacts(spotId);
    if (!facts) return bad("Spot not found", 404);
    const spot = await prisma.spot.findUnique({ where: { id: spotId }, select: { description: true, categories: { select: { categoryId: true } } } });

    if (action === "quality_check") {
      const findings: QualityFinding[] = (await validateSpotForApproval(spotId)).map((i) => ({ level: i.blocking ? "error" : "warning", message: i.message }));
      if (facts.description && facts.description.length < 80) findings.push({ level: "warning", message: "The description is very short" });
      if (facts.description && /!!|best .* in the world|must[- ]visit/i.test(facts.description)) findings.push({ level: "info", message: "The description sounds promotional" });
      if (isAiConfigured()) findings.push(...(await aiQualityFindings(facts)));
      else findings.push({ level: "info", message: "AI checks are off (no OPENAI_API_KEY) — only rule-based checks ran" });
      return json({ findings });
    }

    if (action === "describe") {
      const text = await draftDescription(facts);
      if (!text) return bad("There isn't enough stored information to write a description without guessing. Add a short description or some facts first.", 422);
      const created = await proposeChange({ entityType: "spot", entityId: spotId, field: "description", currentValue: spot?.description ?? null, proposedValue: text, source: "AI_GENERATED", note: "AI draft from stored facts" });
      await logActivity(guard.actor, "ai.describe", { type: "spot", id: spotId, name: facts.name });
      return json({ message: created ? "AI draft added to Suggested changes" : "The AI draft matches what's already there" });
    }

    if (action === "classify") {
      const all = await prisma.category.findMany({ where: { isActive: true }, select: { id: true, name: true } });
      const names = await suggestCategories(facts, all.map((c) => c.name));
      if (!names.length) return bad("The AI couldn't confidently pick a category", 422);
      const ids = all.filter((c) => names.some((n) => n.toLowerCase() === c.name.toLowerCase())).map((c) => c.id).sort((a, b) => a - b);
      const current = (spot?.categories || []).map((c) => c.categoryId).sort((a, b) => a - b);
      const created = await proposeChange({ entityType: "spot", entityId: spotId, field: "categoryIds", currentValue: current, proposedValue: ids, source: "AI_GENERATED", note: `AI suggests: ${names.join(", ")}` });
      await logActivity(guard.actor, "ai.classify", { type: "spot", id: spotId, name: facts.name }, { suggested: names });
      return json({ message: created ? `Suggested ${names.join(", ")} — see Suggested changes` : "The current categories already match" });
    }

    // summarize_reviews — only genuine reviews (visitor + external), never editorial or AI text
    const reviews = await prisma.spotReview.findMany({
      where: { spotId, isHidden: false, reviewType: { in: ["VISITOR", "EXTERNAL"] }, reviewText: { not: null } },
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
      take: 30,
      select: { rating: true, reviewText: true },
    });
    const summary = await summarizeReviews(facts.name, reviews.map((r) => ({ rating: r.rating, text: r.reviewText || "" })));
    if (!summary) return bad("At least 3 written reviews are needed for an honest summary", 422);
    const existing = await prisma.spotFact.findFirst({ where: { spotId, factType: "ai_review_summary" }, select: { content: true } });
    const created = await proposeChange({ entityType: "spot", entityId: spotId, field: "aiReviewSummary", currentValue: existing?.content ?? null, proposedValue: summary, source: "AI_GENERATED", note: `From ${reviews.length} reviews` });
    await logActivity(guard.actor, "ai.summarize_reviews", { type: "spot", id: spotId, name: facts.name }, { reviews: reviews.length });
    return json({ message: created ? "Review summary added to Suggested changes — it will be labelled as AI on the site" : "Summary unchanged" });
  } catch (error) {
    if (error instanceof AiUnavailableError) return bad(error.message, 503);
    return serverError(`POST /api/admin/spots/${spotId}/ai`, error);
  }
}
