import Link from "next/link";
import { QUOTE_STATUS_LABELS, QUOTE_STATUS_TONES, WORK_UNIT_LABELS } from "@/lib/constants";
import type { PriceCheck, SimilarQuote } from "@/lib/data/price-check";
import { formatCentsWhole, formatDate, formatQuantity } from "@/lib/format";
import { roundPrice } from "@/lib/analytics/price-model";
import { Button, Pill } from "@/components/kit/ui";

const dollars = (n: number) => formatCentsWhole(Math.round(n * 100));
function workLine(q: SimilarQuote) {
  const size = q.size ? `${formatQuantity(q.size)} ${WORK_UNIT_LABELS[q.unit ?? ""] ?? ""}${q.height ? ` × ${formatQuantity(q.height)} m high` : ""}` : null;
  const made = q.margin == null ? null : `made ${q.margin.toFixed(0)}% margin`;
  return [size, q.material, formatDate(new Date(q.date)), made].filter(Boolean).join(" · ");
}

/** What he usually charges for this, where this quote sits, and the past quotes behind it. */
export function PriceGuide({ check, price, onUse }: { check: PriceCheck; price: number | null; onUse?: (dollars: number) => void }) {
  const e = check.estimate;
  if (!e) return null;
  const typical = roundPrice(e.price);
  const low = roundPrice(e.low);
  const high = roundPrice(e.high);
  const off = price ? Math.round((price / e.price - 1) * 100) : null;
  const verdict =
    price == null || off == null
      ? null
      : price < e.low
        ? { text: `This quote is ${-off}% under your usual price. Check nothing's been left out.`, tone: "text-warn" }
        : price > e.high
          ? { text: `This quote is ${off}% over your usual price.`, tone: "text-warn" }
          : { text: Math.abs(off) < 3 ? "This quote is right on your usual price." : `This quote is ${Math.abs(off)}% ${off > 0 ? "over" : "under"} your usual price, within your normal range.`, tone: "text-label-2" };

  // The bar runs a little past the range, or as far as this quote.
  const from = Math.min(e.low, price ?? e.low) * 0.92;
  const to = Math.max(e.high, price ?? e.high) * 1.06;
  const at = (v: number) => `${((v - from) / (to - from)) * 100}%`;

  return (
    <div data-testid="price-guide">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="footnote text-label-2">You&apos;d usually charge about</div>
          <div className="text-[2rem] font-semibold leading-tight tracking-[-0.02em]" data-testid="usual-price">
            {dollars(typical)}
          </div>
          <div className="footnote text-label-2">
            Usually between {dollars(low)} and {dollars(high)}, ex GST
          </div>
        </div>
        {onUse && (
          <Button type="button" variant="tinted" size="sm" onClick={() => onUse(typical)}>
            Use {dollars(typical)}
          </Button>
        )}
      </div>

      <div className="relative mt-4 h-2.5 rounded-full bg-fill" aria-hidden>
        <div className="absolute inset-y-0 rounded-full bg-[color-mix(in_oklab,var(--tint)_35%,transparent)]" style={{ left: at(e.low), right: `calc(100% - ${at(e.high)})` }} />
        <div className="absolute inset-y-[-3px] w-[3px] -translate-x-1/2 rounded-full bg-tint" style={{ left: at(e.price) }} />
        {price && <div className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-surface bg-label" style={{ left: at(price) }} />}
      </div>
      {verdict && <p className={`footnote mt-3 font-medium ${verdict.tone}`}>{verdict.text}</p>}
      <p className={`footnote text-label-2 ${verdict ? "mt-1" : "mt-3"}`}>
        From {e.similar} past quotes for this kind of work. Usually within {Math.max(1, Math.round(e.typicalError * 100))}%.
        {e.stretch && " This is well outside the sizes you've quoted before, so treat it as a rough guess."}
        {e.ignored.length > 0 && ` No past quotes to compare the ${e.ignored.join(" or ")} with yet, so it isn't counted.`}
      </p>

      {check.similar.length > 0 && (
        <>
          <h3 className="footnote mt-5 font-semibold text-label-2">Closest past quotes</h3>
          <ul className="mt-1 divide-y divide-separator">
            {check.similar.map((q) => (
              <li key={q.id}>
                {/* A new tab from the form, so a half-written quote isn't lost. */}
                <Link href={`/quotes/${q.id}`} target={onUse ? "_blank" : undefined} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{q.title}</span>
                    <span className="footnote block text-label-2">{workLine(q)}</span>
                  </span>
                  <span className="shrink-0 space-y-1 text-right">
                    <span className="num block font-semibold">{dollars(q.price)}</span>
                    <Pill tone={QUOTE_STATUS_TONES[q.status]}>{QUOTE_STATUS_LABELS[q.status]}</Pill>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Chance of a yes with what's pushing it, and the price worth the most on average. */
export function ChanceOfYes({ check, onUse }: { check: PriceCheck; onUse?: (dollars: number) => void }) {
  const c = check.chance;
  if (!c) return null;
  const average = (c.average * 100).toFixed(0);
  if (!c.trusted) {
    return (
      <p className="text-label-2" data-testid="win-chance">
        About {average}%, your average. Past quotes don&apos;t show a clear enough pattern yet to say more about this one.
      </p>
    );
  }
  const best = check.best ? roundPrice(check.best.price) : null;
  return (
    <div data-testid="win-chance">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div>
          <div className={`text-[2rem] font-semibold leading-none tracking-[-0.02em] ${c.probability >= 0.65 ? "text-good" : c.probability < 0.35 ? "text-bad" : ""}`}>{(c.probability * 100).toFixed(0)}%</div>
          <div className="footnote mt-1 text-label-2">
            at {dollars(c.atPrice)}, vs {average}% on average
          </div>
        </div>
        <ul className="min-w-[220px] flex-1 space-y-1 text-[14px]">
          {c.drivers
            .filter((d) => Math.abs(d.points) >= 1)
            .slice(0, 4)
            .map((d) => (
              <li key={d.group} className="flex justify-between gap-3">
                <span className="truncate text-label-2">{d.label}</span>
                <span className={`num font-semibold ${d.points > 0 ? "text-good" : "text-bad"}`}>
                  {d.points > 0 ? "+" : "−"}
                  {Math.abs(d.points).toFixed(0)} pts
                </span>
              </li>
            ))}
        </ul>
      </div>
      {check.best && best != null && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-fill p-4" data-testid="best-price">
          <p className="footnote min-w-0 flex-1 text-label-2">
            <span className="block text-[15px] font-semibold text-label">
              Best earner on average: {dollars(best)} ({(check.best.chance * 100).toFixed(0)}% chance)
            </span>
            Balances the chance of a yes against profit after your expected costs. Over many quotes like this one, not a promise about this one.
          </p>
          {onUse && (
            <Button type="button" variant="gray" size="sm" onClick={() => onUse(best)}>
              Use {dollars(best)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
