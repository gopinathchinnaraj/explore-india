// Load the stored facts for a spot, in the shape the AI helpers accept. Server-only.
import prisma from "@/lib/db/prisma";
import type { SpotFacts } from "@/lib/ai/contentAssist";

export async function loadSpotFacts(spotId: number): Promise<SpotFacts | null> {
  const s = await prisma.spot.findUnique({
    where: { id: spotId },
    include: {
      destination: { select: { name: true, state: { select: { name: true } } } },
      categories: { select: { category: { select: { name: true } } } },
      facts: { where: { NOT: { factType: { startsWith: "ai_" } } }, orderBy: { fetchedAt: "desc" }, take: 15 },
    },
  });
  if (!s) return null;
  return {
    name: s.name,
    destination: s.destination.name,
    state: s.destination.state?.name ?? null,
    categories: s.categories.map((c) => c.category.name),
    shortDescription: s.shortDescription,
    description: s.description,
    address: s.address,
    bestTimeToVisit: s.bestTimeToVisit,
    openingHours: s.openingHoursVerified ? s.openingHours : null,
    entryFee: s.entryFeeVerified ? s.entryFee : null,
    howToReach: s.howToReach,
    facts: s.facts.map((f) => ({ type: f.factType, title: f.title, content: f.content })),
  };
}
