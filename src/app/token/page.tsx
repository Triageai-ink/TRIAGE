import type { Metadata } from "next";
import PageShell from "@/components/PageShell";
import ComingSoon from "@/components/ComingSoon";

export const metadata: Metadata = { title: "Token" };

export default function TokenPage() {
  return (
    <PageShell label="Token">
      <ComingSoon
        eyebrow="Token"
        title="TRIAGE token"
        description="Details on the token, x402 pay-per-request access and usage pricing will live here."
      />
    </PageShell>
  );
}
