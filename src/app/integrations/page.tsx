import type { Metadata } from "next";
import { Suspense } from "react";
import PageShell from "@/components/PageShell";
import IntegrationsHeader from "@/components/integrations/IntegrationsHeader";
import IntegrationsHub from "@/components/integrations/IntegrationsHub";

export const metadata: Metadata = {
  title: "Integrations Hub",
  description:
    "Connect to TRIAGE with an OpenAI-compatible API, an MCP server, or pay-per-request with x402 on Base.",
};

export default function IntegrationsPage() {
  return (
    <PageShell label="Integrations Hub" className="ig-page">
      <IntegrationsHeader />
      {/* Reading ?tab= opts the hub into client rendering */}
      <Suspense fallback={<div className="lb-panel lb-loading">Loading integrations…</div>}>
        <IntegrationsHub />
      </Suspense>
    </PageShell>
  );
}
