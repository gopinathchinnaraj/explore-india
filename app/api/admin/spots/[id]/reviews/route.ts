// /api/admin/spots/[id]/reviews — review moderation for one spot
//
// POST   { reviewType: "EDITORIAL", reviewText, authorName? }                         editor's note (never shown as a visitor review)
//        { reviewType: "EXTERNAL", source, reviewUrl, authorName?, rating?, reviewText, publishedAt? }
//                                                                                        record a review from another site, with its link
// PATCH  { reviewId, isVerified?, isHidden?, hiddenReason?, reviewText? }              verify / hide / edit (text edits: editorial only)
// DELETE ?reviewId=                                                                     editorial notes and AI summaries are deleted;
//                                                                                        visitor and external reviews are hidden instead
//
// Admins can't create VISITOR reviews: those only come from signed-in visitors.

import { NextRequest } from "next/server";
import prisma from "@/lib/db/prisma";
import { requireAdminApi } from "@/lib/auth/api-guard";
import { logActivity } from "@/lib/admin/activity";
import { refreshCompleteness } from "@/lib/admin/quality";
import { FieldErrors, optNumber, optString, optUrl, reqString } from "@/lib/admin/validate";
import { bad, invalid, json, readJson, routeId, serverError } from "@/lib/admin/http";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  const body = await readJson(request);
  const spot = await prisma.spot.findUnique({ where: { id: spotId }, select: { name: true } });
  if (!spot) return bad("Spot not found", 404);

  const e = new FieldErrors();
  const text = reqString(e, body, "reviewText", 5000);
  try {
    if (body.reviewType === "EDITORIAL") {
      const authorName = optString(e, body, "authorName", 80) || "Explore India editors";
      if (!e.ok || !text) return invalid(e);
      const review = await prisma.spotReview.create({
        data: { spotId, source: "explore_india", reviewType: "EDITORIAL", authorName, reviewText: text, rating: null, publishedAt: new Date(), isVerified: true, createdById: guard.actor.email },
      });
      await logActivity(guard.actor, "review.add_editorial", { type: "spot", id: spotId, name: spot.name }, { reviewId: review.id });
      return json({ review }, { status: 201 });
    }

    if (body.reviewType === "EXTERNAL") {
      const source = reqString(e, body, "source", 60);
      const reviewUrl = optUrl(e, body, "reviewUrl");
      if (!reviewUrl) e.add("reviewUrl", "is required so the review can be traced to where it was published");
      const authorName = optString(e, body, "authorName", 120);
      const rating = optNumber(e, body, "rating", { min: 1, max: 5 });
      const published = optString(e, body, "publishedAt", 40);
      const publishedAt = published ? new Date(published) : null;
      if (publishedAt && isNaN(publishedAt.getTime())) e.add("publishedAt", "must be a date");
      if (!e.ok || !text || !source) return invalid(e);
      const review = await prisma.spotReview.create({
        data: {
          spotId,
          source: source.toLowerCase().replace(/\s+/g, "_"),
          reviewType: "EXTERNAL",
          externalReviewId: `manual:${Date.now()}`,
          authorName: authorName ?? null,
          rating: rating ?? null,
          reviewText: text,
          publishedAt,
          reviewUrl: reviewUrl ?? null,
          isVerified: false,
          createdById: guard.actor.email,
        },
      });
      await logActivity(guard.actor, "review.add_external", { type: "spot", id: spotId, name: spot.name }, { reviewId: review.id, source });
      await refreshCompleteness([spotId]);
      return json({ review }, { status: 201 });
    }
    return bad("reviewType must be EDITORIAL or EXTERNAL");
  } catch (error) {
    return serverError(`POST /api/admin/spots/${spotId}/reviews`, error);
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  const body = await readJson(request);
  const reviewId = Number(body.reviewId);
  if (!Number.isInteger(reviewId) || reviewId <= 0) return bad("reviewId is required");

  try {
    const review = await prisma.spotReview.findFirst({ where: { id: reviewId, spotId } });
    if (!review) return bad("Review not found", 404);
    const data: Record<string, unknown> = {};
    if (typeof body.isVerified === "boolean") data.isVerified = body.isVerified;
    if (typeof body.isHidden === "boolean") {
      data.isHidden = body.isHidden;
      data.hiddenReason = body.isHidden ? String(body.hiddenReason || "").slice(0, 200) || null : null;
    }
    if (typeof body.reviewText === "string") {
      if (review.reviewType !== "EDITORIAL") return bad("Only editorial notes can be edited — other reviews must keep the reviewer's words");
      const t = body.reviewText.trim().slice(0, 5000);
      if (!t) return bad("Text can't be empty");
      data.reviewText = t;
      data.editedAt = new Date();
    }
    if (Object.keys(data).length === 0) return bad("Nothing to change");
    await prisma.spotReview.update({ where: { id: reviewId }, data });
    const action = data.isHidden === true ? "review.hide" : data.isHidden === false ? "review.unhide" : data.isVerified ? "review.verify" : "review.edit";
    await logActivity(guard.actor, action, { type: "review", id: reviewId, name: review.authorName }, { spotId, reason: data.hiddenReason });
    await refreshCompleteness([spotId]);
    return json({ success: true });
  } catch (error) {
    return serverError(`PATCH /api/admin/spots/${spotId}/reviews`, error);
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const guard = await requireAdminApi("content.edit");
  if (!guard.authorized) return guard.response;
  const spotId = await routeId(params);
  if (!spotId) return bad("Invalid spot id");
  const reviewId = Number(request.nextUrl.searchParams.get("reviewId"));
  try {
    const review = await prisma.spotReview.findFirst({ where: { id: reviewId, spotId } });
    if (!review) return bad("Review not found", 404);
    if (review.reviewType === "EDITORIAL" || review.reviewType === "AI_SUMMARY") {
      await prisma.spotReview.delete({ where: { id: reviewId } });
      await logActivity(guard.actor, "review.delete", { type: "review", id: reviewId, name: review.authorName }, { spotId, reviewType: review.reviewType });
      return json({ success: true, deleted: true });
    }
    await prisma.spotReview.update({ where: { id: reviewId }, data: { isHidden: true, hiddenReason: "Removed by admin" } });
    await logActivity(guard.actor, "review.hide", { type: "review", id: reviewId, name: review.authorName }, { spotId });
    await refreshCompleteness([spotId]);
    return json({ success: true, hidden: true });
  } catch (error) {
    return serverError(`DELETE /api/admin/spots/${spotId}/reviews`, error);
  }
}
