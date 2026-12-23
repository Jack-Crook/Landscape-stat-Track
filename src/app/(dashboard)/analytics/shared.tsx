import { Segmented, Pill } from "@/components/kit/ui";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/constants";
import type { CustomerStatus } from "@/lib/analytics/customers";

export const ANALYSIS_TABS = [
  { value: "profit", label: "Profit", href: "/analytics/profit" },
  { value: "pricing", label: "Prices", href: "/analytics/pricing" },
  { value: "win-chance", label: "Win chance", href: "/analytics/win-chance" },
  { value: "customers", label: "Customers", href: "/analytics/customers" },
  { value: "marketing", label: "Lead sources & areas", href: "/analytics/marketing" },
];

export function AnalysisTabs({ value }: { value: string }) {
  return (
    <div className="mb-6">
      <Segmented label="Analysis" options={ANALYSIS_TABS} value={value} />
    </div>
  );
}

const GRADE_TONE: Record<string, Tone> = { A: "green", B: "teal", C: "yellow", D: "red" };

export function GradeBadge({ grade, score, className }: { grade: string | null; score: number | null; className?: string }) {
  if (!grade || score == null) return <Pill className={className}>No jobs yet</Pill>;
  return (
    <Pill tone={GRADE_TONE[grade]} className={cn("num", className)}>
      {grade} · {score}
    </Pill>
  );
}

export const STATUS_TONE: Record<CustomerStatus, Tone> = {
  prospect: "gray",
  new: "blue",
  regular: "green",
  occasional: "teal",
  one_off: "gray",
  at_risk: "orange",
  lapsed: "red",
};

/** A horizontal rate bar with its 95% interval drawn as a faint band. */
export function RateBar({ rate, low, high, base }: { rate: number | null; low: number | null; high: number | null; base?: number }) {
  if (rate == null) return <span className="text-label-3">—</span>;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-2 w-24 shrink-0 rounded-full bg-fill" aria-hidden>
        {low != null && high != null && (
          <div className="absolute inset-y-0 rounded-full bg-[color-mix(in_oklab,var(--series-1)_28%,transparent)]" style={{ left: `${low}%`, width: `${Math.max(1, high - low)}%` }} />
        )}
        <div className="absolute inset-y-[-2px] w-[3px] rounded-full bg-[var(--series-1)]" style={{ left: `calc(${rate}% - 1.5px)` }} />
        {base != null && <div className="absolute inset-y-[-3px] w-px bg-label-3" style={{ left: `${base}%` }} />}
      </div>
      <span className="num">{rate.toFixed(0)}%</span>
    </div>
  );
}

export function plainP(p: number | null) {
  if (p == null) return "";
  if (p < 0.01) return "very unlikely to be chance";
  if (p < 0.05) return "unlikely to be chance";
  if (p < 0.2) return "might be chance";
  return "could easily be chance";
}

export const signedCents = (c: number, fmt: (n: number) => string) => `${c > 0 ? "+" : c < 0 ? "−" : ""}${fmt(Math.abs(c))}`;
