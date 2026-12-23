import { z } from "zod";
import { lineItemTotals } from "./gst";
import { parseAmountInput } from "./money";

export type LineItem = { description: string; quantity: number; unitPrice: number };

const lineItemSchema = z.object({
  description: z.string().trim().min(1, "Describe each line"),
  quantity: z.number().positive("Quantity must be more than 0"),
  unitPrice: z.number().nonnegative(),
});

/** Hidden `lineItems` JSON field from LineItemsEditor → validated lines. */
export const lineItemsField = z
  .string({ error: "Add at least one line" })
  .transform((raw, ctx) => {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid line items" });
      return z.NEVER;
    }
  })
  .pipe(z.array(lineItemSchema).min(1, "Add at least one line"));

/** Parses a quote's stored text column. Bad data → empty list. */
export function parseStoredLines(raw: string | null | undefined): LineItem[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** A line as typed: numbers are still text. */
export type EditableLine = { description: string; quantity: string; unitPrice: string };

const typed = (v: string) => (parseAmountInput(v) == null ? 0 : Number(v.replace(/[$,\s]/g, "")));

export function parseEditable(rows: EditableLine[]): LineItem[] {
  return rows
    .filter((r) => r.description.trim() || r.unitPrice.trim())
    .map((r) => ({ description: r.description.trim(), quantity: typed(r.quantity), unitPrice: typed(r.unitPrice) }));
}

export const subtotalOf = (rows: EditableLine[]) => lineItemTotals(parseEditable(rows), false).subtotal;

/**
 * Makes the lines add up to a price (cents, ex GST). Priced lines keep their share of it; with
 * none priced yet, the first line takes the lot. Any cents lost to rounding go on a line with a
 * quantity of 1, if there is one.
 */
export function linesForPrice(rows: EditableLine[], cents: number, describe: string): EditableLine[] {
  const current = subtotalOf(rows);
  if (current <= 0) {
    const [first, ...rest] = rows.length ? rows : [{ description: "", quantity: "1", unitPrice: "" }];
    return [{ description: first.description.trim() || describe, quantity: "1", unitPrice: (cents / 100).toFixed(2) }, ...rest];
  }
  const scaled = rows.map((r) => (typed(r.unitPrice) ? { ...r, unitPrice: ((typed(r.unitPrice) * cents) / current).toFixed(2) } : r));
  const off = cents - subtotalOf(scaled);
  const single = scaled.findLastIndex((r) => typed(r.quantity) === 1 && typed(r.unitPrice) > 0);
  if (off && single >= 0) scaled[single] = { ...scaled[single], unitPrice: (typed(scaled[single].unitPrice) + off / 100).toFixed(2) };
  return scaled;
}
