import type { Metadata } from "next";
import PageShell from "@/components/PageShell";
import ComingSoon from "@/components/ComingSoon";

export const metadata: Metadata = { title: "Integrations" };

export default function IntegrationsPage() {
  return (
    <PageShell label="Integrations">
      <ComingSoon
        eyebrow="Integrations"
        title="Connect TRIAGE to your stack"
        description="SDKs, wallet hooks and API access for routing requests through trap-tested models."
      />
    </PageShell>
  );
}
