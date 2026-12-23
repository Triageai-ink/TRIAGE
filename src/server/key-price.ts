/** What a key costs, worked out from the live catalogue. Never trusts a price sent by the browser. */
import type { NextResponse } from "next/server";
import { apiError, type ApiError } from "@/lib/api";
import { modelPrice, paymentQuote, stackSubtotal, type ModelPrice, type PaymentQuote } from "@/lib/payments";
import type { KeyStack } from "@/lib/smart-router";
import { getCatalogue, isFreeModel } from "@/server/models";
import { rankModels } from "@/server/ranker";

/** The price of the stack: the chosen models, or Smart Router's picks in Auto Route. Or a ready-to-send error. */
export async function priceStack(stack: KeyStack): Promise<{ quote: PaymentQuote } | { response: NextResponse<ApiError> }> {
  const catalogue = await getCatalogue();
  const auto = stack.routingMode === "auto";
  const ids = auto ? rankModels(catalogue, stack).preselectedModelIds : stack.selectedModels;

  if (catalogue.source === "built-in") {
    // The built-in prices are samples, so nobody may be charged by them.
    if (ids.length && ids.every((id) => isFreeModel(catalogue, id))) return { quote: paymentQuote(0) };
    return { response: apiError(503, "pricing_unavailable", "Live model prices can't be read right now, so no key was made. Try again in a minute.") };
  }
  if (!ids.length) return { response: apiError(400, "invalid_request", "No model fits all of that. Try removing a priority.") };

  const prices: Record<string, ModelPrice> = {};
  for (const m of catalogue.models) {
    prices[m.id] = { pricePerMillion: m.pricing.blendedPer1M, pricePerRequest: catalogue.traits.get(m.id)?.perRequest || null };
  }
  const subtotal = stackSubtotal(ids, prices);
  if (subtotal === null) {
    const unknown = ids.filter((id) => modelPrice(prices[id]) === null).join(", ");
    const message = `These models have no fixed price, so they can't be added to a key: ${unknown}.`;
    return { response: apiError(400, "invalid_request", message, [{ field: "selectedModels", message }]) };
  }
  return { quote: paymentQuote(subtotal) };
}
