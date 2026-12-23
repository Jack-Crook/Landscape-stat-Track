import { TrendingUp } from "lucide-react";
import { getOrg } from "@/lib/auth";
import { loadAnalytics } from "@/lib/data/analytics";
import { categoryStats, marginHistogram, monthlyProfit, profitTrend } from "@/lib/analytics/profit";
import { meanInterval, quantile } from "@/lib/analytics/stats";
import { formatCentsWhole, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EmptyState, LinkButton, Page, PageHeader, Section, StatTile } from "@/components/kit/ui";
import { ColumnChart } from "@/components/charts/charts";
import { AnalysisTabs, plainP, signedCents } from "../shared";

export const metadata = { title: "Profit analysis" };

export default async function ProfitAnalysisPage() {
  const org = await getOrg();
  const a = await loadAnalytics(org.id, org.gstRegistered);
  const jobs = a.jobStats;

  if (jobs.length < 3) {
    return (
      <Page wide>
        <PageHeader title="Profit analysis" />
        <AnalysisTabs value="profit" />
        <Section>
          <EmptyState icon={<TrendingUp />} title="Not enough finished jobs yet" body="Finish a few priced jobs with their costs and this page works out what your work really earns." action={<LinkButton href="/jobs">Go to jobs</LinkButton>} />
        </Section>
      </Page>
    );
  }

  const cats = categoryStats(jobs);
  const series = monthlyProfit(jobs, a.now, 15);
  const trend = profitTrend(series);
  const perJob = meanInterval(jobs.map((j) => j.profit));
  const margins = jobs.filter((j) => j.revenue > 0).map((j) => (j.profit / j.revenue) * 100);
  const medianMargin = quantile(margins, 0.5);
  const losses = jobs.filter((j) => j.profit < 0);
  const hist = marginHistogram(jobs);
  const significant = trend?.pValue != null && trend.pValue < 0.05;
  const best = cats.filter((c) => c.n >= 3 && c.perHour != null).sort((x, y) => y.perHour! - x.perHour!)[0];
  const worst = cats.filter((c) => c.n >= 3 && c.perHour != null).sort((x, y) => x.perHour! - y.perHour!)[0];

  return (
    <Page wide>
      <PageHeader title="Profit analysis" subtitle={`${jobs.length} finished jobs. Profit is after costs, ex GST.`} />
      <AnalysisTabs value="profit" />

      <div className="mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Average profit per job"
          value={perJob ? formatCentsWhole(perJob.mean) : "—"}
          hint={perJob ? `95% range ${formatCentsWhole(perJob.low)} to ${formatCentsWhole(perJob.high)}` : undefined}
        />
        <StatTile label="Typical margin" value={formatPercent(medianMargin)} hint="Median across jobs" />
        <StatTile
          label="Profit trend"
          value={trend ? `${signedCents(Math.round(trend.slope), formatCentsWhole)}/mo` : "—"}
          tone={significant ? (trend!.slope > 0 ? "good" : "bad") : undefined}
          hint={trend ? `Over ${trend.months} months, ${plainP(trend.pValue)}` : "Needs 3+ months"}
        />
        <StatTile
          label="Jobs that lost money"
          value={formatPercent((losses.length / jobs.length) * 100)}
          tone={losses.length / jobs.length > 0.1 ? "bad" : undefined}
          hint={losses.length ? `${losses.length} jobs, ${formatCentsWhole(losses.reduce((s, j) => s + j.profit, 0))} total` : "None"}
        />
      </div>

      <p className="mb-6 rounded-2xl bg-tint-soft p-4 font-medium text-tint-ink">
        {trend == null
          ? "Not enough months yet to call a trend."
          : significant
            ? `Monthly profit is ${trend.slope > 0 ? "rising" : "falling"} by about ${formatCentsWhole(Math.abs(trend.slope))} a month. That's a real trend, not noise (p = ${trend.pValue!.toFixed(3)}).`
            : `Monthly profit moves around but there's no clear trend yet (p = ${trend.pValue!.toFixed(2)}). Busy and quiet months are mostly seasonal.`}
        {best && worst && best.category !== worst.category && ` Per hour, ${best.category} earns the most (${formatCentsWhole(best.perHour!)}) and ${worst.category} the least (${formatCentsWhole(worst.perHour!)}).`}
      </p>

      <Section title="Profit by month" footer="Finished jobs by completion month. The current month is still filling up and is left out of the trend.">
        <ColumnChart
          caption="Revenue and profit by month"
          series={[
            { key: "revenue", name: "Revenue", color: "var(--series-1)" },
            { key: "profit", name: "Profit", color: "var(--series-3)" },
          ]}
          data={series.map((p) => ({ label: p.label, values: { revenue: p.revenue, profit: p.profit } }))}
        />
      </Section>

      <Section
        title="What each kind of work earns"
        flush
        footer="Average ± is the 95% range for the true average: narrow means you can rely on it, wide means you need more jobs. Usual range is what 8 in 10 jobs land between."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[14px]">
            <thead className="footnote text-left text-label-2">
              <tr className="border-b border-separator">
                <th className="px-4 py-2.5 font-medium">Kind of work</th>
                <th className="px-2 py-2.5 text-right font-medium">Jobs</th>
                <th className="px-2 py-2.5 text-right font-medium">Average profit</th>
                <th className="px-2 py-2.5 text-right font-medium">Usual range</th>
                <th className="px-2 py-2.5 text-right font-medium">Margin</th>
                <th className="px-2 py-2.5 text-right font-medium">Per hour</th>
                <th className="px-4 py-2.5 text-right font-medium">Lost money</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {cats.map((c) => (
                <tr key={c.category}>
                  <td className="px-4 py-3 font-medium">{c.category}</td>
                  <td className="num px-2 py-3 text-right">{c.n}</td>
                  <td className="num px-2 py-3 text-right">
                    <div className={cn("font-semibold", c.meanProfit < 0 && "text-bad")}>{formatCentsWhole(c.meanProfit)}</div>
                    {c.profitLow != null && <div className="footnote text-label-2">± {formatCentsWhole((c.profitHigh! - c.profitLow) / 2)}</div>}
                  </td>
                  <td className="num px-2 py-3 text-right text-label-2">
                    {c.n >= 3 ? `${formatCentsWhole(c.p10)} – ${formatCentsWhole(c.p90)}` : "—"}
                  </td>
                  <td className={cn("num px-2 py-3 text-right", c.meanMargin != null && c.meanMargin < 15 && "text-bad")}>
                    {formatPercent(c.meanMargin)}
                    {c.marginLow != null && <div className="footnote text-label-2">± {((c.marginHigh! - c.marginLow) / 2).toFixed(0)} pts</div>}
                  </td>
                  <td className="num px-2 py-3 text-right">
                    {c.perHour == null ? "—" : formatCentsWhole(c.perHour)}
                    {c.perHourLow != null && <div className="footnote text-label-2">± {formatCentsWhole((c.perHourHigh! - c.perHourLow) / 2)}</div>}
                  </td>
                  <td className={cn("num px-4 py-3 text-right", c.lossRate > 10 && "text-bad")}>{c.lossRate ? `${c.lossRate.toFixed(0)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="How margins are spread" footer="Number of jobs in each margin band. A long tail on the left means some jobs are badly underquoted.">
        <ColumnChart
          height={180}
          valueFormat="number"
          caption="Jobs by profit margin"
          series={[{ key: "jobs", name: "Jobs", color: "var(--series-7)" }]}
          data={hist.map((h) => ({ label: h.label, values: { jobs: h.count } }))}
        />
      </Section>
    </Page>
  );
}
