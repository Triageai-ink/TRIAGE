/**
 * POST /api/v1/router/recommend: ranks the whole model catalogue for a job.
 *
 *   { job?, customPrompt?, filters? } → RecommendResponse
 *
 * Open to everyone, no wallet needed: it calls no AI model and saves nothing.
 */
import { NextResponse } from "next/server";
import { recommendSchema, type RecommendResponse } from "@/lib/smart-router";
import { parseJsonBody } from "@/lib/api";
import { getCatalogue, publicSource } from "@/server/models";
import { rankModels } from "@/server/ranker";

export async function POST(req: Request) {
  const parsed = await parseJsonBody(req, recommendSchema);
  if ("response" in parsed) return parsed.response;
  const { job, customPrompt, filters } = parsed.data;

  const catalogue = await getCatalogue();
  const { rankedModels, preselectedModelIds } = rankModels(catalogue, { job, customPrompt, filters });
  const body: RecommendResponse = {
    job,
    filters,
    source: publicSource(catalogue),
    scannedCount: catalogue.models.length,
    matchCount: rankedModels.length,
    rankedModels,
    preselectedModelIds,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
