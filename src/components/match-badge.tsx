"use client";
import { Pill } from "./ui";
import { useT } from "@/lib/i18n";
import type { MatchOutcome } from "@/lib/matching";

const TONE: Record<MatchOutcome, "green" | "blue" | "amber" | "red" | "slate"> = {
  matched: "green",
  within_tolerance: "blue",
  mismatch: "red",
  awaiting_goods_receipt: "amber",
  no_po_reference: "amber",
  po_not_found: "red",
};

export function MatchBadge({ outcome }: { outcome: MatchOutcome }) {
  const { t } = useT();
  return <Pill tone={TONE[outcome]}>{t(`match.${outcome}`)}</Pill>;
}
