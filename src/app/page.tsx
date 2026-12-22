import type { Metadata } from "next";
import Landing from "@/components/Landing";

export const metadata: Metadata = {
  title: { absolute: "TRIAGE — Next-Generation Systems" },
};

export default function HomePage() {
  return <Landing />;
}
