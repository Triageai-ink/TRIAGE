import type { Metadata } from "next";
import { Suspense } from "react";
import PageShell from "@/components/PageShell";
import ComingSoon from "@/components/ComingSoon";
import SelectedModel from "./SelectedModel";

export const metadata: Metadata = { title: "Playground" };

export default function PlaygroundPage() {
  return (
    <PageShell label="Playground">
      <ComingSoon
        eyebrow="Playground"
        title="Test a model against crypto traps"
        description="Send your own honeypots, phishing approvals and contract code to any model and see how it responds."
      >
        <Suspense fallback={null}>
          <SelectedModel />
        </Suspense>
      </ComingSoon>
    </PageShell>
  );
}
