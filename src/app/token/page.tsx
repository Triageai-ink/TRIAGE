import type { Metadata } from "next";
import PageShell from "@/components/PageShell";
import TokenHeader from "@/components/token/TokenHeader";
import TokenHub from "@/components/token/TokenHub";

export const metadata: Metadata = {
  title: "$TRIAGE Token",
  description:
    "Hold $TRIAGE for 25–35% off routed requests, estimate your savings, and earn rewards for crypto scam tests.",
};

export default function TokenPage() {
  return (
    <PageShell label="$TRIAGE Token">
      <TokenHeader />
      <TokenHub />
    </PageShell>
  );
}
