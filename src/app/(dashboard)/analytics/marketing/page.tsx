import { Megaphone } from "lucide-react";
import { getOrg } from "@/lib/auth";
import { DIMENSIONS, loadAnalytics, type DimensionKey } from "@/lib/data/analytics";
import { formatCentsWhole, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EmptyState, LinkButton, Notice, Page, PageHeader, Section, Segmented } from "@/components/kit/ui";
import { BarList } from "@/components/charts/charts";
import { AnalysisTabs, RateBar } from "../shared";

export const metadata = { title: "Lead sources & areas" };

const RECORDED_KEY: Record<DimensionKey, "leadSource" | "area" | "clientType" | "ageBracket"> = {
  leadSource: "leadSource",
  area: "area",
  clientType: "clientType",
  ageBracket: "ageBracket",
};

export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ by?: string }> }) {
  const org = await getOrg();
  const { by } = await searchParams;
  const dim = DIMENSIONS.find((d) => d.key === by) ?? DIMENSIONS[0];
  const a = await loadAnalytics(org.id, org.gstRegistered);
  const rows = a.breakdowns[dim.key];
  const recorded = a.recorded[RECORDED_KEY[dim.key]];

  if (a.recorded.clients === 0) {
    return (
      <Page wide>
        <PageHeader title="Lead sources & areas" />
        <AnalysisTabs value="marketing" />
        <Section>
          <EmptyState icon={<Megaphone />} title="No clients yet" body="Add clients with how they found you to see which marketing brings the best customers." action={<LinkButton href="/clients/new">Add client</LinkButton>} />
        </Section>
      </Page>
    );
  }

  const known = rows.filter((r) => r.key !== "__none");
  const overallWin = (() => {
    const q = rows.reduce((s, r) => s + r.quotes, 0);
    return q ? (rows.reduce((s, r) => s + r.won, 0) / q) * 100 : undefined;
  })();
  const solid = known.filter((r) => r.clients >= 3);
  const bestValue = [...solid].filter((r) => r.lifetimePerClient != null).sort((x, y) => y.lifetimePerClient! - x.lifetimePerClient!)[0];
  const bestWin = [...solid].filter((r) => r.quotes >= 5 && r.winRate != null).sort((x, y) => y.winRate! - x.winRate!)[0];
  const worstWin = [...solid].filter((r) => r.quotes >= 5 && r.winRate != null).sort((x, y) => x.winRate! - y.winRate!)[0];
  const showKm = dim.key === "area";

  return (
    <Page wide>
      <PageHeader title="Lead sources & areas" subtitle="Where your customers come from, and which ones are worth chasing" />
      <AnalysisTabs value="marketing" />

      <Segmented
        label="Break down by"
        className="mb-5"
        value={dim.key}
        options={DIMENSIONS.map((d) => ({ value: d.key, label: d.label, href: `/analytics/marketing?by=${d.key}` }))}
      />

      {recorded < a.recorded.clients && (
        <Notice tone="info" title={`${dim.label} recorded for ${recorded} of ${a.recorded.clients} clients`}>
          Fill it in on each client (Edit client → For your analysis) to make this sharper.{dim.key === "area" && " Areas are read from the address when the suburb is blank."}
        </Notice>
      )}

      {(bestValue || bestWin) && (
        <p className="mb-6 rounded-2xl bg-tint-soft p-4 font-medium text-tint-ink">
          {bestValue && `Most valuable clients: ${bestValue.label}, ${formatCentsWhole(bestValue.lifetimePerClient)} profit each so far. `}
          {bestWin && `Highest yes rate: ${bestWin.label} (${bestWin.winRate!.toFixed(0)}% of quotes)`}
          {bestWin && worstWin && worstWin.key !== bestWin.key && `; lowest: ${worstWin.label} (${worstWin.winRate!.toFixed(0)}%)`}
          {bestWin && "."}
        </p>
      )}

      <div className="grid gap-x-6 lg:grid-cols-2">
        <Section title="Profit by group">
          <BarList
            caption={`Profit by ${dim.label.toLowerCase()}`}
            items={rows.filter((r) => r.profit > 0).slice(0, 10).map((r) => ({ key: r.key, label: r.label, value: r.profit, sub: `${r.jobs} jobs · ${r.clients} clients` }))}
          />
        </Section>
        <Section title="Profit per client so far">
          <BarList
            caption={`Lifetime profit per client by ${dim.label.toLowerCase()}`}
            color="var(--series-3)"
            items={rows
              .filter((r) => (r.lifetimePerClient ?? 0) > 0)
              .sort((x, y) => (y.lifetimePerClient ?? 0) - (x.lifetimePerClient ?? 0))
              .slice(0, 10)
              .map((r) => ({ key: r.key, label: r.label, value: r.lifetimePerClient ?? 0, sub: r.repeatRate != null ? `${r.repeatRate.toFixed(0)}% come back for more` : undefined }))}
          />
        </Section>
      </div>

      <Section
        title={`By ${dim.label.toLowerCase()}`}
        flush
        footer={
          dim.key === "ageBracket"
            ? "Age groups describe your customer base. Use them to aim marketing, never to treat a client differently."
            : "The shaded band on the win rate is its 95% range; the tick is your overall rate. Small groups have wide bands, so don't read much into them yet."
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-[14px]">
            <thead className="footnote text-left text-label-2">
              <tr className="border-b border-separator">
                <th className="px-4 py-2.5 font-medium">{dim.label}</th>
                <th className="px-2 py-2.5 text-right font-medium">Clients</th>
                <th className="px-2 py-2.5 font-medium">Quotes won</th>
                <th className="px-2 py-2.5 text-right font-medium">Jobs</th>
                <th className="px-2 py-2.5 text-right font-medium">Profit</th>
                <th className="px-2 py-2.5 text-right font-medium">Per job</th>
                <th className="px-2 py-2.5 text-right font-medium">Margin</th>
                <th className="px-2 py-2.5 text-right font-medium">Come back</th>
                {showKm && <th className="px-2 py-2.5 text-right font-medium">Km per job</th>}
                <th className="px-4 py-2.5 text-right font-medium">Avg score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {rows.map((r) => (
                <tr key={r.key} className={cn(r.key === "__none" && "text-label-2")}>
                  <td className="px-4 py-2.5 font-medium">{r.label}</td>
                  <td className="num px-2 py-2.5 text-right">{r.clients}</td>
                  <td className="px-2 py-2.5">
                    {r.quotes ? (
                      <span className="flex items-center gap-2">
                        <RateBar rate={r.winRate} low={r.winLow} high={r.winHigh} base={overallWin} />
                        <span className="footnote text-label-2">
                          {r.won}/{r.quotes}
                        </span>
                      </span>
                    ) : (
                      <span className="text-label-3">—</span>
                    )}
                  </td>
                  <td className="num px-2 py-2.5 text-right">{r.jobs}</td>
                  <td className={cn("num px-2 py-2.5 text-right font-semibold", r.profit < 0 && "text-bad")}>{formatCentsWhole(r.profit)}</td>
                  <td className="num px-2 py-2.5 text-right">{formatCentsWhole(r.profitPerJob)}</td>
                  <td className={cn("num px-2 py-2.5 text-right", r.margin != null && r.margin < 20 && "text-bad")}>{formatPercent(r.margin)}</td>
                  <td className="num px-2 py-2.5 text-right">{formatPercent(r.repeatRate)}</td>
                  {showKm && <td className="num px-2 py-2.5 text-right">{r.kmPerJob == null ? "—" : r.kmPerJob.toFixed(0)}</td>}
                  <td className="num px-4 py-2.5 text-right">{r.avgScore == null ? "—" : r.avgScore.toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </Page>
  );
}
