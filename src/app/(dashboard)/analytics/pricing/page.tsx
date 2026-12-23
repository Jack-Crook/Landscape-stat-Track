import { Tag } from "lucide-react";
import { getOrg } from "@/lib/auth";
import { loadAnalytics, loadPriceModel } from "@/lib/data/analytics";
import { MIN_CATEGORY_ROWS, MIN_PRICE_ROWS, usesOf } from "@/lib/analytics/price-model";
import { formatCentsWhole, formatDate, formatPercent } from "@/lib/format";
import { toCents } from "@/lib/money";
import { EmptyState, LinkButton, Notice, Page, PageHeader, Row, Section, StatTile } from "@/components/kit/ui";
import { AnalysisTabs } from "../shared";

export const metadata = { title: "Price guide" };

const signed = (share: number) => `${share >= 0 ? "+" : "−"}${Math.abs(share * 100).toFixed(0)}%`;

export default async function PricingPage() {
  const org = await getOrg();
  const [{ quoteRows }, { model, rows }] = await Promise.all([loadAnalytics(org.id), loadPriceModel(org.id)]);

  const bare = quoteRows.filter((q) => q.status !== "draft" && toCents(q.subtotal) > 0 && (!q.workSize || !q.category?.trim())).sort((a, b) => toCents(b.subtotal) - toCents(a.subtotal));
  const missing = bare.length > 0 && (
    <Section
      title={`${bare.length} quote${bare.length === 1 ? "" : "s"} without a size or category`}
      flush
      footer="Biggest first. Adding the size, unit and material to old quotes is the quickest way to get closer prices."
    >
      {bare.slice(0, 10).map((q) => (
        <Row key={q.id} href={`/quotes/${q.id}?edit=1`} title={q.title} subtitle={[q.category, formatDate(q.sentAt ?? q.createdAt)].filter(Boolean).join(" · ")} detail={formatCentsWhole(toCents(q.subtotal))} />
      ))}
    </Section>
  );

  if (!model) {
    return (
      <Page wide>
        <PageHeader title="Price guide" />
        <AnalysisTabs value="pricing" />
        <Section>
          <EmptyState
            icon={<Tag />}
            title="Still learning"
            body={`Once ${MIN_PRICE_ROWS} quotes with a category have gone out, new quotes show what you usually charge for that work. ${rows.length} so far.`}
            action={<LinkButton href="/quotes/new">New quote</LinkButton>}
          />
        </Section>
        {missing}
      </Page>
    );
  }

  const sizedIn = new Map<string, number>();
  const quotesIn = new Map<string, number>();
  for (const r of rows) {
    const c = r.category!.trim().toLowerCase();
    quotesIn.set(c, (quotesIn.get(c) ?? 0) + 1);
    if (usesOf(r).size) sizedIn.set(c, (sizedIn.get(c) ?? 0) + 1);
  }
  const sized = rows.filter((r) => usesOf(r).size).length;
  const table = [...quotesIn]
    .map(([c, quotes]) => ({
      category: rows.find((r) => r.category!.trim().toLowerCase() === c)!.category!.trim(),
      quotes,
      sized: sizedIn.get(c) ?? 0,
      learned: model.byCategory.find((m) => m.category.toLowerCase() === c),
    }))
    .sort((a, b) => b.quotes - a.quotes);
  const better = model.baselineError > 0 ? 1 - model.typicalError / model.baselineError : 0;
  const learned = [
    model.doubling != null && { label: "Twice the size", value: `×${model.doubling.toFixed(2)}`, hint: model.doubling < 1.95 ? "Bigger jobs cost less per metre." : "Price goes up in step with size." },
    model.hardAccess != null && { label: "Hard access, against normal", value: signed(model.hardAccess), hint: "Stairs, no machine access." },
    { label: "Your prices, per year", value: signed(model.yearly), hint: "After allowing for the kind and size of work." },
  ].filter(Boolean) as { label: string; value: string; hint: string }[];

  return (
    <Page wide>
      <PageHeader title="Price guide" subtitle={`Learned from ${rows.length} quotes, won and lost`} />
      <AnalysisTabs value="pricing" />

      <div className="mb-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Usually within" value={formatPercent(model.typicalError * 100)} tone={model.typicalError <= 0.15 ? "good" : model.typicalError > 0.3 ? "warn" : undefined} hint="Half its guesses land closer than this, on quotes it wasn't shown" />
        <StatTile label="Going by category alone" value={formatPercent(model.baselineError * 100)} hint={better > 0.05 ? `The guide's error is ${(better * 100).toFixed(0)}% smaller` : "No better than this yet. Sizes will help."} />
        <StatTile label="Range holds" value={formatPercent(model.coverage * 100)} hint="Quotes that fell inside their own range. It aims for 80%." />
        <StatTile label="Quotes with a size" value={`${sized} of ${rows.length}`} tone={sized < rows.length / 2 ? "warn" : undefined} hint="Size matters more than anything else here" />
      </div>

      {sized < rows.length / 2 && (
        <Notice tone="info" title="Most quotes don't say how big the work was">
          Until they do, a price can only be a typical one for that kind of work.
        </Notice>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Section title="By kind of work" flush footer={`A category needs ${MIN_CATEGORY_ROWS} quotes before it gets a price.`}>
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead className="footnote text-left text-label-2">
                <tr className="border-b border-separator">
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-2 py-2.5 text-right font-medium">Quotes</th>
                  <th className="px-2 py-2.5 text-right font-medium">With a size</th>
                  <th className="px-4 py-2.5 text-right font-medium">Usually within</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {table.map((c) => (
                  <tr key={c.category}>
                    <td className="px-4 py-2.5 font-medium">{c.category}</td>
                    <td className="num px-2 py-2.5 text-right">{c.quotes}</td>
                    <td className="num px-2 py-2.5 text-right">{c.sized}</td>
                    <td className="num px-4 py-2.5 text-right font-semibold">{!c.learned || c.learned.quotes < MIN_CATEGORY_ROWS ? "—" : formatPercent(c.learned.typicalError * 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="What moves your prices">
          <dl className="space-y-3">
            {learned.map((l) => (
              <div key={l.label} className="flex items-start justify-between gap-4">
                <dt>
                  <span className="block font-medium">{l.label}</span>
                  <span className="footnote text-label-2">{l.hint}</span>
                </dt>
                <dd className="num font-semibold">{l.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>

      {model.materials.length > 0 && (
        <Section title="Materials" flush footer="Against your average price for the same category and size.">
          {model.materials.slice(0, 15).map((m) => (
            <Row key={`${m.category}|${m.material}`} title={m.material} subtitle={`${m.category} · ${m.quotes} quotes`} detail={<span className="num font-semibold text-label">{signed(m.effect)}</span>} />
          ))}
        </Section>
      )}

      {missing}

      <Section title="How it works">
        <p className="footnote text-label-2">
          A ridge regression (a standard statistical model) learns from every quote you&apos;ve sent: the kind of work, its size and height, the material, site access and the date. It predicts
          what you would usually charge, not what the job should cost, so if you&apos;ve always charged too little for something, it will too. Check the margin on the closest past quotes. Every
          accuracy figure comes from pricing each quote with a model that never saw it. It relearns each time you open this page.
        </p>
      </Section>
    </Page>
  );
}
