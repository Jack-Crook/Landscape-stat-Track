"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Field, Section } from "@/components/kit/ui";
import { FormMessage, SubmitButton } from "@/components/kit/client";
import { LineItemsEditor, toEditable } from "@/components/forms/line-items-editor";
import type { FormState } from "@/lib/actions";
import { SITE_ACCESS, WORK_UNIT_LABELS, WORK_UNITS } from "@/lib/constants";
import type { PriceCheck } from "@/lib/data/price-check";
import { formatCents } from "@/lib/format";
import { linesForPrice, subtotalOf } from "@/lib/line-items";
import { parseAmountInput } from "@/lib/money";
import { priceForMargin } from "@/lib/finance";
import { saveQuote } from "./actions";
import { ChanceOfYes, PriceGuide } from "./price-guide";

export type QuoteFormValues = {
  id?: string;
  title?: string;
  clientId?: string | null;
  category?: string | null;
  validUntil?: string;
  notes?: string | null;
  estimatedCost?: string | null;
  workSize?: string | null;
  workUnit?: string | null;
  workHeight?: string | null;
  material?: string | null;
  siteAccess?: string | null;
  lineItems?: { description: string; quantity: number; unitPrice: number }[];
};

const amount = (v: string) => {
  const cents = parseAmountInput(v);
  return cents != null && cents > 0 ? cents / 100 : null;
};

/** Asks the server what past quotes say, shortly after typing stops. Best effort: the form works without it. */
function usePriceCheck(input: Record<string, string | number | null>) {
  const body = JSON.stringify(input);
  const [answer, setAnswer] = useState<{ body: string; check: PriceCheck } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/quotes/price-check", { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: abort.signal });
        if (res.ok) setAnswer({ body, check: await res.json() });
      } catch {
        // Offline, or overtaken by a newer question.
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [body]);
  return { check: answer?.check ?? null, stale: answer != null && answer.body !== body };
}

export function QuoteForm({
  quote,
  clients,
  categories,
  gstRegistered,
  categoryMargins,
  materials,
}: {
  quote?: QuoteFormValues;
  clients: { id: string; name: string }[];
  categories: string[];
  gstRegistered: boolean;
  /** Median past margin (%) per job category, from completed jobs. */
  categoryMargins: Record<string, number>;
  /** Materials used on past quotes. */
  materials: string[];
}) {
  const [state, action] = useActionState<FormState, FormData>(saveQuote, {});
  const [cost, setCost] = useState(quote?.estimatedCost ?? "");
  const [margin, setMargin] = useState(35);
  const [category, setCategory] = useState(quote?.category ?? "");
  const [clientId, setClientId] = useState(quote?.clientId ?? "");
  const [work, setWork] = useState({
    size: quote?.workSize ? String(Number(quote.workSize)) : "",
    unit: quote?.workUnit ?? "m2",
    height: quote?.workHeight ? String(Number(quote.workHeight)) : "",
    material: quote?.material ?? "",
    access: quote?.siteAccess ?? "",
  });
  const describe = (patch: Partial<typeof work>) => setWork((w) => ({ ...w, ...patch }));
  const [lines, setLines] = useState(() => toEditable(quote?.lineItems));
  // The editor keeps its own rows while typing; a new key starts it again from `lines`.
  const [linesKey, setLinesKey] = useState(0);
  const subtotal = subtotalOf(lines);
  const e = state.errors ?? {};

  const costCents = Math.max(0, parseAmountInput(cost) ?? 0);
  const suggested = costCents > 0 ? priceForMargin(costCents, margin) : null;
  const currentMargin = subtotal > 0 && costCents > 0 ? ((subtotal - costCents) / subtotal) * 100 : null;
  const past = categoryMargins[category];

  const { check, stale } = usePriceCheck({
    quoteId: quote?.id ?? null,
    clientId: clientId || null,
    category: category.trim() || null,
    size: amount(work.size),
    unit: work.unit,
    height: amount(work.height),
    material: work.material.trim() || null,
    access: work.access || null,
    price: subtotal > 0 ? subtotal / 100 : null,
    cost: costCents > 0 ? costCents / 100 : null,
  });
  const usePrice = (dollars: number) => {
    const size = amount(work.size) ? `, ${work.size} ${WORK_UNIT_LABELS[work.unit]}` : "";
    setLines(linesForPrice(lines, Math.round(dollars * 100), `${category.trim() || "Work"}${size}`));
    setLinesKey((k) => k + 1);
  };

  return (
    <form action={action} noValidate>
      {quote?.id && <input type="hidden" name="id" value={quote.id} />}
      <FormMessage state={state} />
      <Section title="Quote">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" htmlFor="title" error={e.title} className="sm:col-span-2">
            <input id="title" name="title" className="field" defaultValue={quote?.title} placeholder="e.g. Front garden makeover" aria-invalid={!!e.title} />
          </Field>
          <Field label="Client" htmlFor="clientId">
            <select id="clientId" name="clientId" className="field" value={clientId} onChange={(ev) => setClientId(ev.target.value)}>
              <option value="">No client</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category" htmlFor="category" hint="Used for the price guide and insights.">
            <input id="category" name="category" list="quote-categories" className="field" value={category} onChange={(ev) => setCategory(ev.target.value)} />
            <datalist id="quote-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Valid until" htmlFor="validUntil" error={e.validUntil}>
            <input id="validUntil" name="validUntil" type="date" className="field" defaultValue={quote?.validUntil} />
          </Field>
        </div>
      </Section>

      <Section title="The work" footer="Optional and private. The more quotes have a size and material, the closer the price guide gets.">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Field label="Size" htmlFor="workSize" error={e.workSize}>
            <input id="workSize" name="workSize" inputMode="decimal" className="field num" value={work.size} onChange={(ev) => describe({ size: ev.target.value })} placeholder="0" aria-invalid={!!e.workSize} />
          </Field>
          <Field label="Measured in" htmlFor="workUnit">
            <select id="workUnit" name="workUnit" className="field" value={work.unit} onChange={(ev) => describe({ unit: ev.target.value })}>
              {WORK_UNITS.map((u) => (
                <option key={u.key} value={u.key}>
                  {u.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Height (m)" htmlFor="workHeight" error={e.workHeight}>
            <input id="workHeight" name="workHeight" inputMode="decimal" className="field num" value={work.height} onChange={(ev) => describe({ height: ev.target.value })} placeholder="Walls, hedges" aria-invalid={!!e.workHeight} />
          </Field>
          <Field label="Site access" htmlFor="siteAccess" hint="Hard: stairs, no machines.">
            <select id="siteAccess" name="siteAccess" className="field" value={work.access} onChange={(ev) => describe({ access: ev.target.value })}>
              <option value="">Not noted</option>
              {SITE_ACCESS.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Main material" htmlFor="material" className="col-span-2">
            <input id="material" name="material" list="quote-materials" className="field" value={work.material} onChange={(ev) => describe({ material: ev.target.value })} placeholder="e.g. Sandstone blocks" />
            <datalist id="quote-materials">
              {materials.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
        </div>
      </Section>

      <Section title="Lines">
        <LineItemsEditor key={linesKey} initial={lines} gstRegistered={gstRegistered} error={e.lineItems?.[0]} onChange={setLines} />
      </Section>

      <Section
        title="Pricing helper"
        footer="Private: never shown to the client. Your expected costs are carried onto the job so you can see whether it blew out."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your expected costs (ex GST)" htmlFor="estimatedCost" error={e.estimatedCost}>
            <input id="estimatedCost" name="estimatedCost" inputMode="decimal" className="field num" value={cost} onChange={(ev) => setCost(ev.target.value)} placeholder="Materials, hire, labour…" />
          </Field>
          <Field label={`Target margin: ${margin}%`} htmlFor="margin">
            <input id="margin" type="range" min={5} max={70} step={1} value={margin} onChange={(ev) => setMargin(Number(ev.target.value))} className="mt-3 w-full accent-[var(--tint)]" />
          </Field>
        </div>
        {suggested != null && (
          <div className="mt-4 grid grid-cols-2 gap-4 rounded-xl bg-fill p-4 sm:grid-cols-3">
            <div>
              <div className="footnote text-label-2">Suggested price (ex GST)</div>
              <div className="num headline">{formatCents(suggested)}</div>
            </div>
            <div>
              <div className="footnote text-label-2">This quote&apos;s margin</div>
              <div className={`num headline ${currentMargin != null && currentMargin < margin ? "text-warn" : ""}`}>
                {currentMargin == null ? "—" : `${currentMargin.toFixed(0)}%`}
              </div>
            </div>
            {past != null && (
              <div>
                <div className="footnote text-label-2">Your usual on {category}</div>
                <div className="num headline">{past.toFixed(0)}%</div>
              </div>
            )}
          </div>
        )}
      </Section>

      {check && (
        <Section title="Price guide" action={<Link href="/analytics/pricing">How it works</Link>} footer="Worked out from your own past quotes, ex GST. Private: never shown to the client.">
          <div aria-live="polite" aria-busy={stale} className={`space-y-5 transition-opacity ${stale ? "opacity-60" : ""}`}>
            {check.estimate ? <PriceGuide check={check} price={subtotal > 0 ? subtotal / 100 : null} onUse={usePrice} /> : <p className="text-label-2">{check.missing}</p>}
            {check.chance && (
              <div className="border-t border-separator pt-5">
                <h3 className="headline mb-3">Chance of a yes</h3>
                <ChanceOfYes check={check} onUse={usePrice} />
              </div>
            )}
          </div>
        </Section>
      )}

      <Section title="Notes for the client">
        <textarea name="notes" className="field" defaultValue={quote?.notes ?? ""} placeholder="Inclusions, exclusions, timing, payment terms…" aria-label="Notes" />
      </Section>

      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{quote?.id ? "Save quote" : "Create quote"}</SubmitButton>
      </div>
    </form>
  );
}
