import { Target } from "lucide-react";
import { getOrg } from "@/lib/auth";
import { loadWinModel, WIN_FEATURES } from "@/lib/data/analytics";
import { MIN_EXAMPLES } from "@/lib/analytics/win-model";
import { toCents } from "@/lib/money";
import { formatCentsWhole, formatPercent } from "@/lib/format";
import { QUOTE_STATUS_LABELS, QUOTE_STATUS_TONES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { EmptyState, LinkButton, Page, PageHeader, Pill, Row, Section, StatTile } from "@/components/kit/ui";
import { BarList } from "@/components/charts/charts";
import { AnalysisTabs, RateBar } from "../shared";

export const metadata = { title: "Win chance" };

function chanceTone(p: number) {
  return p >= 0.65 ? "text-good" : p < 0.35 ? "text-bad" : "text-label";
}

export default async function WinChancePage() {
  const org = await getOrg();
  const a = await loadWinModel(org.id, org.gstRegistered);

  if (!a.win.ok) {
    return (
      <Page wide>
        <PageHeader title="Win chance" />
        <AnalysisTabs value="win-chance" />
        <Section>
          <EmptyState
            icon={<Target />}
            title="Still learning"
            body={
              <>
                {a.win.reason} Mark quotes as accepted, declined or no response, and fill in how each client found you, their area and type. Progress: {Math.min(a.win.n, MIN_EXAMPLES)} of {MIN_EXAMPLES}.
              </>
            }
            action={<LinkButton href="/quotes">Go to quotes</LinkButton>}
          />
        </Section>
      </Page>
    );
  }

  const m = a.win.model;
  const base = m.baseRate * 100;
  const maxWeight = Math.max(...m.importance.map((i) => i.weight), 1e-9);
  const pickRight = m.metrics.auc != null ? m.metrics.auc * 100 : null;
  const pipeline = a.openQuotes.filter((q) => q.quote.status === "sent");
  const expected = pipeline.reduce((s, q) => s + (q.prediction?.probability ?? 0) * toCents(q.quote.subtotal), 0);
  const groups = m.importance
    .map((imp) => ({ ...imp, levels: m.effects.filter((e) => e.group === imp.group && e.n > 0) }))
    .filter((g) => g.levels.length > 1);

  return (
    <Page wide>
      <PageHeader title="Win chance" subtitle={`Learned from ${m.n} quotes with an outcome (${m.wins} won)`} />
      <AnalysisTabs value="win-chance" />

      <div className="mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Overall win rate" value={formatPercent(base)} hint={`${m.wins} of ${m.n} quotes`} />
        <StatTile
          label="Picks the winner"
          value={pickRight == null ? "—" : formatPercent(pickRight)}
          tone={pickRight != null && pickRight >= 70 ? "good" : undefined}
          hint="Given one won and one lost quote it hasn't seen, how often it rates the winner higher. 50% is a coin toss."
        />
        <StatTile
          label="Better than guessing"
          value={formatPercent(Math.max(0, m.metrics.skill * 100))}
          hint="Error vs always guessing your average win rate"
        />
        <StatTile label="Expected from sent quotes" value={formatCentsWhole(expected)} hint={`${pipeline.length} awaiting an answer, ex GST, weighted by chance`} />
      </div>

      {a.openQuotes.length > 0 && (
        <Section title="Open quotes, best bets first" flush footer="Ranked by chance × value. Chase the ones near the top; rethink the price or follow-up on the long shots.">
          {a.openQuotes.slice(0, 12).map(({ quote: q, client, prediction }) => {
            const p = prediction?.probability ?? 0;
            const why = prediction?.drivers.filter((d) => Math.abs(d.points) >= 2).slice(0, 2) ?? [];
            return (
              <Row
                key={q.id}
                href={`/quotes/${q.id}`}
                title={
                  <span className="flex items-center gap-2">
                    {q.title}
                    <Pill tone={QUOTE_STATUS_TONES[q.status]}>{QUOTE_STATUS_LABELS[q.status]}</Pill>
                  </span>
                }
                subtitle={[client?.name, ...why.map((d) => `${d.label} ${d.points > 0 ? "+" : "−"}${Math.abs(d.points).toFixed(0)}`)].filter(Boolean).join(" · ")}
                detail={
                  <div>
                    <div className={cn("text-[17px] font-semibold", chanceTone(p))}>{(p * 100).toFixed(0)}%</div>
                    <div className="footnote">{formatCentsWhole(toCents(q.subtotal))}</div>
                  </div>
                }
              />
            );
          })}
        </Section>
      )}

      <div className="grid gap-x-6 lg:grid-cols-[1fr_1.4fr]">
        <Section title="What matters most" footer="How much each factor moves the chance of a yes, relative to the biggest one.">
          <BarList
            caption="Factor importance"
            valueFormat="percent"
            color="var(--series-3)"
            items={m.importance.map((i) => ({ key: i.group, label: i.label, value: (i.weight / maxWeight) * 100 }))}
          />
        </Section>
        <Section title="Price and margin">
          <ul className="space-y-3">
            {m.numericEffects.map((e) => (
              <li key={e.group}>
                <div className="font-medium">{e.label}</div>
                <div className="footnote text-label-2">
                  {Math.abs(e.multiplier - 1) < 0.05
                    ? "Makes little difference."
                    : `Odds of a yes ${e.multiplier > 1 ? "rise" : "fall"} ×${e.multiplier.toFixed(2)} ${e.per}.`}
                </div>
              </li>
            ))}
          </ul>
          <p className="footnote mt-4 text-label-2">
            Odds ×0.5 roughly turns a 60% chance into 43%; ×2 turns 40% into 57%.
          </p>
        </Section>
      </div>

      {groups.map((g) => (
        <Section
          key={g.group}
          title={g.label}
          flush
          footer={g.group === "ageBracket" ? "Age groups describe who says yes, not who to turn away. Treat every client the same." : undefined}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[14px]">
              <thead className="footnote text-left text-label-2">
                <tr className="border-b border-separator">
                  <th className="px-4 py-2.5 font-medium">{WIN_FEATURES.find((f) => f.key === g.group)?.label}</th>
                  <th className="px-2 py-2.5 text-right font-medium">Quotes</th>
                  <th className="px-2 py-2.5 font-medium">Won (with 95% range)</th>
                  <th className="px-4 py-2.5 text-right font-medium">Odds vs average</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {g.levels
                  .sort((x, y) => y.oddsMultiplier - x.oddsMultiplier)
                  .map((l) => (
                    <tr key={l.level}>
                      <td className="px-4 py-2.5 font-medium">{l.levelLabel}</td>
                      <td className="num px-2 py-2.5 text-right">{l.n}</td>
                      <td className="px-2 py-2.5">
                        <RateBar rate={l.rate * 100} low={l.low * 100} high={l.high * 100} base={base} />
                      </td>
                      <td className={cn("num px-4 py-2.5 text-right font-semibold", l.oddsMultiplier >= 1.25 && "text-good", l.oddsMultiplier <= 0.8 && "text-bad")}>
                        ×{l.oddsMultiplier.toFixed(2)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Section>
      ))}

      <Section title="Can you trust it?" footer="Each prediction band compares what the model said with what actually happened, on quotes it was not trained on.">
        <table className="w-full text-[14px]">
          <thead className="footnote text-left text-label-2">
            <tr>
              <th className="pb-2 font-medium">Model said</th>
              <th className="pb-2 text-right font-medium">Quotes</th>
              <th className="pb-2 text-right font-medium">Average prediction</th>
              <th className="pb-2 text-right font-medium">Actually won</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-separator">
            {m.calibration.map((c) => (
              <tr key={c.label}>
                <td className="py-2">{c.label}</td>
                <td className="num py-2 text-right">{c.n}</td>
                <td className="num py-2 text-right">{formatPercent(c.predicted * 100)}</td>
                <td className="num py-2 text-right font-semibold">{formatPercent(c.actual * 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="footnote mt-4 text-label-2">
          How it works: a logistic regression (a standard statistical model) learns from every quote marked accepted, declined or no response. It is tested
          by hiding a fifth of the quotes, training on the rest and checking its guesses, five times over. Patterns are associations, not proof of cause:
          referral clients may say yes more because they already trust you, not because of the referral itself. It retrains every time you open this page.
        </p>
      </Section>
    </Page>
  );
}
