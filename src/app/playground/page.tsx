import type { Metadata } from "next";
import { Suspense } from "react";
import PageShell from "@/components/PageShell";
import PlaygroundHeader from "@/components/router/PlaygroundHeader";
import RouterPlayground from "@/components/router/RouterPlayground";

export const metadata: Metadata = {
  title: "Smart Router Playground",
  description:
    "See how TRIAGE routes crypto prompts by risk: complexity tier, selected model, cost against a frontier baseline and live failover.",
};

export default function PlaygroundPage() {
  return (
    <PageShell label="Smart Router Playground">
      {/* Reading ?model= opts the playground into client rendering */}
      <Suspense
        fallback={
          <>
            <PlaygroundHeader />
            <div className="lb-panel lb-loading">Loading playground…</div>
          </>
        }
      >
        <RouterPlayground />
      </Suspense>
    </PageShell>
  );
}
