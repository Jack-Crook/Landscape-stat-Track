import Link from "next/link";
import { Users } from "lucide-react";
import { getOrg } from "@/lib/auth";
import { loadAnalytics } from "@/lib/data/analytics";
import { CUSTOMER_STATUS_LABELS, type CustomerScore } from "@/lib/analytics/customers";
import { formatCentsWhole, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EmptyState, LinkButton, Page, PageHeader, Pill, Row, Section, Segmented, StatTile } from "@/components/kit/ui";
import { AnalysisTabs, GradeBadge, STATUS_TONE } from "../shared";

export const metadata = { title: "Customer scores" };

const FILTERS: { value: string; label: string; match: (c: CustomerScore) => boolean }[] = [
  { value: "all", label: "All", match: (c) => c.jobs > 0 },
  { value: "regular", label: "Regulars", match: (c) => c.status === "regular" },
  { value: "risk", label: "Overdue or lapsed", match: (c) => c.status === "at_risk" || c.status === "lapsed" },
  { value: "one_off", label: "One-off", match: (c) => c.status === "one_off" },
  { value: "prospect", label: "No jobs yet", match: (c) => c.status === "prospect" },
];

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const org = await getOrg();
  const { show = "all" } = await searchParams;
  const a = await loadAnalytics(org.id, org.gstRegistered);
  const withJobs = a.customers.filter((c) => c.jobs > 0);

  if (withJobs.length === 0) {
    return (
      <Page wide>
        <PageHeader title="Customer scores" />
        <AnalysisTabs value="customers" />
        <Section>
          <EmptyState icon={<Users />} title="No finished jobs yet" body="Once clients have finished, priced jobs, each one gets a score from what they earn you, how they pay and how often they come back." action={<LinkButton href="/clients">Go to clients</LinkButton>} />
        </Section>
      </Page>
    );
  }

  const filter = FILTERS.find((f) => f.value === show) ?? FILTERS[0];
  const shown = a.customers.filter(filter.match);
  const regulars = withJobs.filter((c) => c.status === "regular");
  const slipping = withJobs.filter((c) => c.status === "at_risk" || c.status === "lapsed").sort((x, y) => y.profitPerYear - x.profitPerYear);
  const totalProfit = withJobs.reduce((s, c) => s + Math.max(0, c.profit), 0);
  const top = [...withJobs].sort((x, y) => y.profit - x.profit).slice(0, Math.max(1, Math.ceil(withJobs.length * 0.2)));
  const topShare = totalProfit > 0 ? (top.reduce((s, c) => s + Math.max(0, c.profit), 0) / totalProfit) * 100 : null;
  const regularShare = totalProfit > 0 ? (regulars.reduce((s, c) => s + Math.max(0, c.profit), 0) / totalProfit) * 100 : null;
  const projected = withJobs.reduce((s, c) => s + c.projected12m, 0);

  return (
    <Page wide>
      <PageHeader title="Customer scores" subtitle={`${withJobs.length} clients with finished work`} />
      <AnalysisTabs value="customers" />

      <div className="mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Regular customers" value={String(regulars.length)} hint={regularShare != null ? `${regularShare.toFixed(0)}% of all profit` : undefined} />
        <StatTile label="Top 20% of clients" value={formatPercent(topShare)} hint="Share of profit they bring" />
        <StatTile
          label="Overdue or lapsed"
          value={String(slipping.length)}
          tone={slipping.length ? "warn" : undefined}
          hint={slipping.length ? `Worth ${formatCentsWhole(slipping.reduce((s, c) => s + Math.max(0, c.profitPerYear), 0))} a year` : "Everyone's on track"}
        />
        <StatTile label="Next 12 months (rough)" value={formatCentsWhole(projected)} hint="Profit if clients keep their pattern" />
      </div>

      {slipping.length > 0 && (
        <Section title="Regulars who haven't booked" flush footer="Clients with 3+ jobs who are well past their usual gap. A call or text often brings them back.">
          {slipping.slice(0, 8).map((c) => (
            <Row
              key={c.id}
              href={`/clients/${c.id}`}
              title={c.name}
              subtitle={`Usually every ${Math.round(c.typicalGapDays ?? 0)} days · last job ${c.daysSinceLast} days ago`}
              detail={<span className="font-semibold text-label">{formatCentsWhole(c.profitPerYear)}/yr</span>}
              trailing={<Pill tone={STATUS_TONE[c.status]}>{CUSTOMER_STATUS_LABELS[c.status]}</Pill>}
            />
          ))}
        </Section>
      )}

      <Segmented
        label="Show"
        className="mb-3"
        value={filter.value}
        options={FILTERS.map((f) => ({ value: f.value, label: f.label, href: f.value === "all" ? "/analytics/customers" : `/analytics/customers?show=${f.value}` }))}
      />
      <Section
        title="Scorecard"
        flush
        footer="Score out of 100: profit per year 35%, how fast they pay 20%, how often they come back 20%, margin 15%, quotes accepted 10%. Profit, margin and loyalty are ranked against your other clients."
      >
        {shown.length === 0 ? (
          <p className="p-4 text-label-2">Nobody here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[14px]">
              <thead className="footnote text-left text-label-2">
                <tr className="border-b border-separator">
                  <th className="px-4 py-2.5 font-medium">Client</th>
                  <th className="px-2 py-2.5 font-medium">Score</th>
                  <th className="px-2 py-2.5 font-medium">Pattern</th>
                  <th className="px-2 py-2.5 text-right font-medium">Jobs</th>
                  <th className="px-2 py-2.5 text-right font-medium">Profit</th>
                  <th className="px-2 py-2.5 text-right font-medium">Per year</th>
                  <th className="px-2 py-2.5 text-right font-medium">Margin</th>
                  <th className="px-2 py-2.5 text-right font-medium">Pays in</th>
                  <th className="px-4 py-2.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {shown.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5 font-medium">
                      <Link href={`/clients/${c.id}`} className="text-tint-ink hover:underline">
                        {c.name}
                      </Link>
                    </td>
                    <td className="px-2 py-2.5">
                      <GradeBadge grade={c.grade} score={c.score} />
                    </td>
                    <td className="px-2 py-2.5">
                      <Pill tone={STATUS_TONE[c.status]}>{CUSTOMER_STATUS_LABELS[c.status]}</Pill>
                    </td>
                    <td className="num px-2 py-2.5 text-right">{c.jobs}</td>
                    <td className={cn("num px-2 py-2.5 text-right", c.profit < 0 && "text-bad")}>{formatCentsWhole(c.profit)}</td>
                    <td className="num px-2 py-2.5 text-right">{c.jobs ? formatCentsWhole(c.profitPerYear) : "—"}</td>
                    <td className={cn("num px-2 py-2.5 text-right", c.margin != null && c.margin < 20 && "text-bad")}>{formatPercent(c.margin)}</td>
                    <td className={cn("num px-2 py-2.5 text-right", (c.medianDaysToPay ?? 0) > 21 && "text-warn")}>
                      {c.medianDaysToPay == null ? "—" : `${Math.round(c.medianDaysToPay)}d`}
                    </td>
                    <td className="footnote px-4 py-2.5 text-label-2">{c.tags.join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </Page>
  );
}
