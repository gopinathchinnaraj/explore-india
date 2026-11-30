// Harness Engineering — Tool Executor
// Executes validated tool calls. The AI never has direct DB or API access.
// All tool results are sanitized before returning to the AI.
// Server-side only.

import { validateToolArgs, HARNESS_RULES, type ToolName } from "./toolDefinitions";
import { getDestinations, searchDestinations } from "@/lib/services/destinationService";
import { searchSpots, getSpotBySlug, getNearbySpots } from "@/lib/services/spotService";
// Database-only readers: visitors' questions must never spend SerpApi credits.
// Fresh data reaches the database only through the admin sync pipeline.
import { getPublicSpotReviews, getPublicSpotVideos } from "@/lib/services/publicReadService";
import prisma from "@/lib/db/prisma";

export interface ToolCallResult {
  toolName: ToolName;
  success: boolean;
  data?: unknown;
  error?: string;
}

// Track tool calls per request to enforce MAX_TOOL_CALLS_PER_REQUEST
export class ToolExecutor {
  private callCount = 0;

  async execute(
    toolName: ToolName,
    args: Record<string, unknown>
  ): Promise<ToolCallResult> {
    // Rule: limit tool calls
    if (this.callCount >= HARNESS_RULES.MAX_TOOL_CALLS_PER_REQUEST) {
      return {
        toolName,
        success: false,
        error: `Maximum tool calls (${HARNESS_RULES.MAX_TOOL_CALLS_PER_REQUEST}) reached for this request`,
      };
    }

    // Validate arguments
    const validation = validateToolArgs(toolName, args);
    if (!validation.valid) {
      return { toolName, success: false, error: validation.error };
    }

    this.callCount++;
    console.log(`[ToolExecutor] Executing tool: ${toolName} (call ${this.callCount}/${HARNESS_RULES.MAX_TOOL_CALLS_PER_REQUEST})`);

    try {
      const data = await this.dispatch(toolName, args);
      return { toolName, success: true, data };
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Unknown error";
      console.error(`[ToolExecutor] Tool ${toolName} failed:`, msg);
      return { toolName, success: false, error: msg };
    }
  }

  private async dispatch(toolName: ToolName, args: Record<string, unknown>): Promise<unknown> {
    switch (toolName) {
      case "search_destinations":
        return this.searchDestinations(args);

      case "search_spots":
        return this.searchSpots(args);

      case "get_spot_details":
        return this.getSpotDetails(args);

      case "get_nearby_spots":
        return this.getNearbySpots(args);

      case "get_reviews":
        return this.getReviews(args);

      case "get_videos":
        return this.getVideos(args);

      case "get_destination_spots":
        return this.getDestinationSpots(args);

      case "get_travel_information":
        return this.getTravelInformation(args);

      default:
        throw new Error(`Unknown tool: ${toolName}`);
    }
  }

  private async searchDestinations(args: Record<string, unknown>) {
    const query = String(args.query);
    const limit = typeof args.limit === "number" ? args.limit : 10;
    const results = await searchDestinations(query);
    return results.slice(0, limit).map((d) => ({
      id: d.id,
      name: d.name,
      slug: d.slug,
      rating: d.rating,
      reviewCount: d.reviewCount,
      categories: d.categories.map((c) => c.name),
      address: d.address,
    }));
  }

  private async searchSpots(args: Record<string, unknown>) {
    const place = typeof args.destination === "string" ? args.destination.trim() : "";
    const query = typeof args.query === "string" ? args.query.trim() : "";
    const category = typeof args.category === "string" ? args.category : undefined;
    const limit = typeof args.limit === "number" ? args.limit : 10;

    const categorySlug = category ? category.toLowerCase().replace(/\s+/g, "-") : undefined;

    // Resolve the area. An exact state ("Karnataka", "Goa") searches the whole state.
    // Anything else ("Hampi", "Agra") is a loose area match on destination name, spot
    // name and address — spots of one town are often spread over several destinations.
    // A partial state name ("Tamil") is the last resort.
    let scopeName: string | null = null;
    let spots: Awaited<ReturnType<typeof searchSpots>> = [];
    if (place) {
      const exactState = await prisma.state.findFirst({
        where: {
          isActive: true,
          OR: [{ name: { equals: place, mode: "insensitive" } }, { slug: place.toLowerCase().replace(/\s+/g, "-") }],
        },
        select: { id: true, name: true },
      });
      if (exactState) {
        scopeName = exactState.name;
        spots = await searchSpots(query, { stateId: exactState.id, categorySlug, limit });
      } else {
        scopeName = place;
        spots = await searchSpots(query, { area: place, categorySlug, limit });
        if (spots.length === 0) {
          const partialState = await prisma.state.findFirst({
            where: { isActive: true, name: { contains: place, mode: "insensitive" } },
            select: { id: true, name: true },
          });
          if (partialState) {
            scopeName = partialState.name;
            spots = await searchSpots(query, { stateId: partialState.id, categorySlug, limit });
          }
        }
      }
    } else {
      spots = await searchSpots(query, { categorySlug, limit });
    }

    if (spots.length === 0) {
      return {
        message: `No stored spots matched${scopeName ? ` in ${scopeName}` : ""}${query ? ` for "${query}"` : ""}${category ? ` in category ${category}` : ""}.`,
        spots: [],
      };
    }

    return {
      destination: scopeName,
      spots: spots.map((s) => ({
        id: s.id,
        name: s.name,
        slug: s.slug,
        rating: s.rating,
        reviewCount: s.reviewCount,
        categories: s.categories.map((c) => c.name),
        latitude: s.latitude,
        longitude: s.longitude,
      })),
    };
  }

  private async getSpotDetails(args: Record<string, unknown>) {
    const slug = String(args.slug);
    const spot = await getSpotBySlug(slug);
    if (!spot) return { error: `Spot "${slug}" not found` };

    return {
      id: spot.id,
      name: spot.name,
      description: spot.description,
      rating: spot.rating,
      reviewCount: spot.reviewCount,
      address: spot.address,
      categories: spot.categories.map((c) => c.name),
      latitude: spot.latitude,
      longitude: spot.longitude,
      destination: spot.destination.name,
    };
  }

  private async getNearbySpots(args: Record<string, unknown>) {
    const spotId = Number(args.spot_id);
    const radiusKm = typeof args.radius_km === "number" ? args.radius_km : 10;
    const limit = typeof args.limit === "number" ? args.limit : 8;

    const nearby = await getNearbySpots(spotId, { radiusKm, limit });
    return nearby.map((n) => ({
      id: n.id,
      name: n.name,
      slug: n.slug,
      distanceKm: n.distanceKm,
      rating: n.rating,
      categories: n.categories.map((c) => c.name),
    }));
  }

  private async getReviews(args: Record<string, unknown>) {
    const spotId = Number(args.spot_id);
    const sort = (args.sort as "relevant" | "newest" | "highest" | "lowest") || "relevant";
    const limit = typeof args.limit === "number" ? args.limit : 8;

    const result = await getPublicSpotReviews(spotId, sort, limit);
    // Return only what the AI needs — not raw DB records
    return result.reviews.map((r) => ({
      // VISITOR / EXTERNAL are genuine reviews; EDITORIAL is the site's own note — never present it as a visitor's
      type: r.reviewType,
      authorName: r.authorName,
      rating: r.rating,
      text: r.reviewText?.slice(0, 300),
      publishedAt: r.publishedAt,
    }));
  }

  private async getVideos(args: Record<string, unknown>) {
    const spotId = Number(args.spot_id);
    const limit = typeof args.limit === "number" ? args.limit : 6;

    const result = await getPublicSpotVideos(spotId, limit);
    return result.videos.map((v) => ({
      title: v.title,
      channel: v.channelName,
      contentType: v.contentType,
      url: v.videoUrl,
      viewCount: v.viewCount,
    }));
  }


  private async getDestinationSpots(args: Record<string, unknown>) {
    const slug = String(args.slug).trim().toLowerCase();
    const limit = typeof args.limit === "number" ? args.limit : 15;
    const category = typeof args.category === "string" ? args.category.trim() : "";
    const destination = await prisma.destination.findFirst({ where: { slug, isActive: true, status: "APPROVED" }, select: { id: true, name: true } });
    if (!destination) return { error: `Destination "${slug}" not found` };
    const spots = await prisma.spot.findMany({
      where: {
        destinationId: destination.id,
        status: "APPROVED",
        isActive: true,
        ...(category ? { categories: { some: { category: { name: { equals: category, mode: "insensitive" } } } } } : {}),
      },
      orderBy: [{ isFeatured: "desc" }, { discoveryScore: { sort: "desc", nulls: "last" } }, { rating: { sort: "desc", nulls: "last" } }],
      take: limit,
      select: { id: true, name: true, slug: true, rating: true, shortDescription: true, visitDurationMinutes: true, categories: { select: { category: { select: { name: true } } } } },
    });
    return {
      destination: destination.name,
      spots: spots.map((s) => ({ ...s, categories: s.categories.map((c) => c.category.name) })),
    };
  }

  private async getTravelInformation(args: Record<string, unknown>) {
    const spotId = Number(args.spot_id);
    const s = await prisma.spot.findFirst({
      where: { id: spotId, status: "APPROVED", isActive: true },
      select: {
        name: true,
        openingHours: true,
        openingHoursVerified: true,
        entryFee: true,
        entryFeeVerified: true,
        bestTimeToVisit: true,
        visitDurationMinutes: true,
        howToReach: true,
        accessibilityInfo: true,
        facts: { where: { NOT: { factType: { startsWith: "ai_" } } }, select: { factType: true, title: true, content: true, source: true }, take: 10 },
      },
    });
    if (!s) return { error: "Spot not found or not published" };
    return {
      name: s.name,
      // Unverified hours and fees are withheld so they can't be repeated as fact
      openingHours: s.openingHoursVerified ? s.openingHours : null,
      entryFee: s.entryFeeVerified ? s.entryFee : null,
      bestTimeToVisit: s.bestTimeToVisit,
      visitDurationMinutes: s.visitDurationMinutes,
      howToReach: s.howToReach,
      accessibility: s.accessibilityInfo,
      facts: s.facts.map((f) => ({ type: f.factType, title: f.title, content: f.content.slice(0, 500), source: f.source })),
      note: "Fields that are null are unknown — say so rather than guessing.",
    };
  }
}
