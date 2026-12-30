import type { Metadata } from "next";
import { Suspense } from "react";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import CodingTools from "@/components/integrations/CodingTools";
import PlatformHub from "@/components/integrations/PlatformHub";

export const metadata: Metadata = {
  title: "Integrations",
  description: "Connect Triage to Cursor, Python, TypeScript, Telegram and trading bots, or any REST app in 60 seconds.",
};

export default function IntegrationsPage() {
  return (
    <PageShell label="Integrations">
      <PageHeader
        eyebrow="Integrations"
        title="Plug Triage Into Anything."
        subtitle="Drop one base URL and key into your favorite tools in 60 seconds."
      />
      <CodingTools />
      {/* Reading ?tab= opts the hub into client rendering */}
      <Suspense fallback={<div className="lb-panel lb-loading ig--spaced">Loading integrations…</div>}>
        <PlatformHub />
      </Suspense>
    </PageShell>
  );
}
