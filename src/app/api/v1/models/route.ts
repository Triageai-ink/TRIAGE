/**
 * GET /api/v1/models [?search=…] [&provider=…] [&tier=fast|reasoning]
 *
 * Every model TRIAGE can route to, with provider, pricing, context length and a
 * speed tier, plus TRIAGE's own routing fields: triage_tier, free_tier and
 * job_tags. `source` is "triage-router", or "built-in" for the fallback list
 * with sample prices.
 */
import { NextResponse } from "next/server";
import type { ListModelsResponse, ModelSpeedTier } from "@/types/triage";
import { apiError } from "@/lib/api";
import { filterModels, getCatalogue, publicSource } from "@/server/models";
import { listModels } from "@/server/ranker";

const TIERS: ModelSpeedTier[] = ["fast", "reasoning"];

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const search = q.get("search")?.trim() || undefined;
  const provider = q.get("provider")?.trim() || undefined;
  const tier = q.get("tier")?.trim().toLowerCase() || undefined;
  if (tier && !TIERS.includes(tier as ModelSpeedTier)) {
    return apiError(400, "invalid_request", `tier must be one of: ${TIERS.join(", ")}.`, [
      { field: "tier", message: "Unknown tier." },
    ]);
  }

  const catalogue = await getCatalogue();
  const listed = listModels(catalogue);
  const models = filterModels(listed, { search, provider, tier: tier as ModelSpeedTier | undefined });
  const body: ListModelsResponse = {
    source: publicSource(catalogue),
    fetchedAt: catalogue.fetchedAt,
    stale: catalogue.stale,
    total: listed.length,
    count: models.length,
    models,
  };
  const isLive = catalogue.source === "openrouter" && !catalogue.stale;
  return NextResponse.json(body, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      // Don't let a cache hold on to a fallback list.
      "Cache-Control": isLive ? "public, max-age=60, s-maxage=300" : "no-store",
    },
  });
}
