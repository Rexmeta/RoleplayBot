import { personaXText as tx } from "@/lib/personaXText";
import { useTranslation } from "react-i18next";
import type { LedgerUtterance } from "@shared/schema/conversationLedger";

export function ledgerStatusLabels(row: LedgerUtterance): string[] {
  const labels = [tx("t188")];
  if (row.providerState === "pending") labels.push(tx("t189"));
  if (!["not_required", "verified", "confirmed"].includes(row.recognitionState)) labels.push(tx("t190"));
  if (row.captureState === "gap") labels.push(tx("t191"));
  if (row.speaker === "ai" && row.mode === "voice" && row.playbackState !== "completed") {
    labels.push(row.playbackState === "interrupted" ? tx("t192") : tx("t193"));
  }
  if (row.providerState === "interrupted") labels.push(tx("t194"));
  if (row.providerState === "failed") labels.push(tx("t195"));
  return labels;
}

export function LedgerMessageStatus({ row }: { row?: LedgerUtterance }) {
  useTranslation();
  if (!row) return null;
  return <div className="flex flex-wrap gap-1 mt-1" aria-label={tx("t196")}>
    {ledgerStatusLabels(row).map((label, i) =>
      <span key={label} className={`text-[10px] px-1.5 py-0.5 rounded ${i === 0 ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800"}`}>{label}</span>
    )}
  </div>;
}
