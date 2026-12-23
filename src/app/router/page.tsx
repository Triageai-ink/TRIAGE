import type { Metadata } from "next";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import KeyManager from "@/components/integrations/KeyManager";

export const metadata: Metadata = {
  title: "Smart Router",
  description: "Pick up to 10 AI models, route between them automatically, and use them all through one API key.",
};

export default function RouterPage() {
  return (
    <PageShell label="Smart Router">
      <PageHeader
        eyebrow="Smart Router · Unified API"
        title="One Key. Your Stack."
        subtitle="Pick up to 10 models. Route automatically. Plug in anywhere."
      />
      <div className="ig ig--spaced">
        <KeyManager />
      </div>
    </PageShell>
  );
}
