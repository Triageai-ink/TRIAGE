/**
 * GET /api/v1/models [?search=…] [&provider=…] [&tier=fast|reasoning]
 *
 * Every model TRIAGE can run through OpenRouter, with provider, pricing,
 * context length and a speed tier. `source` says whether the list is live
 * ("openrouter") or the built-in fallback ("built-in", with sample prices).
 */
import { NextResponse } from "next/server";
import type { ListModelsResponse, ModelSpeedTier } from "@/types/triage";
import { apiError } from "@/lib/api";
import { filterModels, getCatalogue } from "@/server/models";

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
  const models = filterModels(catalogue.models, { search, provider, tier: tier as ModelSpeedTier | undefined });
  const body: ListModelsResponse = {
    source: catalogue.source,
    fetchedAt: catalogue.fetchedAt,
    stale: catalogue.stale,
    total: catalogue.models.length,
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
