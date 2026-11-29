import { Pill } from "./ui";
import type { MatchOutcome } from "@/lib/matching";

const META: Record<MatchOutcome, { label: string; tone: "green" | "blue" | "amber" | "red" | "slate" }> = {
  matched: { label: "Matched", tone: "green" },
  within_tolerance: { label: "In tolerance", tone: "blue" },
  mismatch: { label: "Mismatch", tone: "red" },
  no_po_reference: { label: "No PO", tone: "amber" },
  po_not_found: { label: "PO not found", tone: "red" },
};

export function MatchBadge({ outcome }: { outcome: MatchOutcome }) {
  const m = META[outcome];
  return <Pill tone={m.tone}>{m.label}</Pill>;
}
