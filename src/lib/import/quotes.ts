/**
 * Turns a spreadsheet of past quotes or jobs (saved as CSV) into quotes.
 * Pure: scripts/import-quotes.ts does the reading, printing and saving.
 *
 * Never guesses: a row it can't read is left out and reported with the reason.
 */
import { CLIENT_TYPES, LEAD_SOURCES } from "../constants";
import { parseAmountInput } from "../money";

export type ImportedQuote = {
  /** Row in the spreadsheet, counting the heading as 1. */
  row: number;
  date: Date;
  client: string | null;
  title: string;
  category: string | null;
  /** Cents, ex GST. */
  price: number;
  /** Cents, ex GST. */
  cost: number | null;
  size: number | null;
  unit: "m2" | "m" | "m3" | "hours" | "each" | null;
  height: number | null;
  material: string | null;
  access: "easy" | "normal" | "hard" | null;
  outcome: "accepted" | "declined" | "no_response";
  leadSource: string | null;
  clientType: string | null;
  suburb: string | null;
  notes: string | null;
};

type Field = Exclude<keyof ImportedQuote, "row"> | "priceInc";

/** Headings he might use, compared in lower case with punctuation dropped. */
const HEADINGS: Record<Field, string[]> = {
  date: ["date", "quote date", "job date", "sent", "date sent", "date quoted", "start date"],
  client: ["client", "customer", "name", "client name", "customer name"],
  title: ["title", "job", "job name", "description", "job description", "details"],
  category: ["category", "type", "job type", "type of work", "work type", "kind of work", "service"],
  price: ["price", "quote", "amount", "total", "quoted", "quoted price", "quote price", "quote amount", "price ex gst", "price ex", "ex gst", "subtotal"],
  priceInc: ["price inc gst", "price incl gst", "price including gst", "total inc gst", "total incl gst", "inc gst", "incl gst"],
  cost: ["cost", "costs", "total cost", "expected cost", "expected costs", "cost ex gst"],
  size: ["size", "area", "quantity", "qty", "measurement", "measurements", "dimensions", "m2", "sqm", "metres", "length"],
  unit: ["unit", "units", "measured in", "uom"],
  height: ["height", "height m", "wall height"],
  material: ["material", "materials", "main material", "product"],
  access: ["access", "site access"],
  outcome: ["outcome", "result", "status", "won", "accepted", "won lost", "got the job", "got job"],
  leadSource: ["lead source", "source", "how they found us", "found us", "referral source"],
  clientType: ["client type", "customer type"],
  suburb: ["suburb", "area suburb", "location", "town"],
  notes: ["notes", "comments", "note"],
};

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const UNITS: [RegExp, NonNullable<ImportedQuote["unit"]>][] = [
  [/^(m2|m²|sqm|sq m|sq metres?|square met(er|re)s?)$/, "m2"],
  [/^(m3|m³|cubic met(er|re)s?|cubes?)$/, "m3"],
  [/^(m|lm|lin m|lineal m|lineal met(er|re)s?|linear met(er|re)s?|met(er|re)s?)$/, "m"],
  [/^(h|hrs?|hours?)$/, "hours"],
  [/^(ea|each|items?|units?|plants?|trees?)$/, "each"],
];
export function parseUnit(raw: string): ImportedQuote["unit"] {
  const u = raw.trim().toLowerCase().replace(/[./]/g, " ").replace(/\s+/g, " ").trim();
  return UNITS.find(([re]) => re.test(u))?.[1] ?? null;
}

/** "40", "40 m2", "12.5 lm", or "12m x 0.8m" (length by height for a wall, otherwise an area). */
export function parseSize(raw: string, category: string | null): { size: number; unit: ImportedQuote["unit"]; height: number | null } | null {
  const s = raw.trim().toLowerCase().replace(/,(?=\d{3}\b)/g, "");
  const by = /^(\d+(?:\.\d+)?)\s*m?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*m?$/.exec(s);
  if (by) {
    const [a, b] = [Number(by[1]), Number(by[2])];
    if (!a || !b) return null;
    if (/wall|fence|hedg|screen/i.test(category ?? "")) return { size: Math.max(a, b), unit: "m", height: Math.min(a, b) };
    return { size: Math.round(a * b * 100) / 100, unit: "m2", height: null };
  }
  const one = /^(\d+(?:\.\d+)?)\s*(.*)$/.exec(s);
  if (!one || !Number(one[1])) return null;
  if (!one[2]) return { size: Number(one[1]), unit: null, height: null };
  const unit = parseUnit(one[2]);
  return unit ? { size: Number(one[1]), unit, height: null } : null;
}

/** 14/3/2026 is 14 March: these are Australian dates. ISO dates work too. */
export function parseAuDate(raw: string): Date | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  const au = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  const [y, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : au ? [au[3].length === 2 ? 2000 + +au[3] : +au[3], +au[2], +au[1]] : [0, 0, 0];
  if (!y) return null;
  const date = new Date(y, m - 1, d, 12);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

export function parseOutcome(raw: string): ImportedQuote["outcome"] | null {
  const s = plain(raw);
  if (/^(y|yes|won|win|accepted|approved|done|complete|completed|paid|invoiced|true|1|got it|got the job)$/.test(s)) return "accepted";
  if (/^(n|no|lost|loss|declined|rejected|too dear|too expensive|false|0)$/.test(s)) return "declined";
  if (/^(no response|no reply|no answer|ghosted|never heard back|nothing)$/.test(s)) return "no_response";
  return null;
}

const matchKey = (raw: string, options: readonly { key: string; label: string }[]) => {
  const s = plain(raw);
  if (!s) return null;
  return options.find((o) => plain(o.key) === s || plain(o.label) === s)?.key ?? options.find((o) => plain(o.label).split(" ").includes(s))?.key ?? null;
};

export type ImportOptions = {
  /** Whether the price column includes GST. A heading that says so wins. */
  gst?: "inc" | "ex";
  /** For a list with no outcome column, like finished jobs. */
  outcome?: ImportedQuote["outcome"];
};

export function readQuotes(table: string[][], options: ImportOptions = {}) {
  const [headings = [], ...body] = table;
  const columns = new Map<Field, number>();
  const unknown: string[] = [];
  headings.forEach((h, i) => {
    const field = (Object.keys(HEADINGS) as Field[]).find((f) => HEADINGS[f].includes(plain(h)));
    if (field && !columns.has(field)) columns.set(field, i);
    else if (h.trim()) unknown.push(h.trim());
  });

  const problems: string[] = [];
  if (!columns.has("date")) problems.push("No date column.");
  if (!columns.has("price") && !columns.has("priceInc")) problems.push("No price column.");
  if (!columns.has("outcome") && !options.outcome) problems.push("No outcome column. If every row went ahead, add --outcome accepted.");
  const priceHeading = columns.has("price") ? plain(headings[columns.get("price")!]) : "";
  if (columns.has("price") && !/\bex\b|subtotal/.test(priceHeading) && !options.gst) problems.push(`Does "${headings[columns.get("price")!]}" include GST? Add --gst inc or --gst ex.`);
  if (problems.length) return { quotes: [], skipped: [], warnings: [], unknown, problems };

  const quotes: ImportedQuote[] = [];
  const skipped: { row: number; reason: string }[] = [];
  const warnings: { row: number; reason: string }[] = [];
  const exGst = (cents: number) => cents - Math.round(cents / 11);

  body.forEach((cells, i) => {
    const row = i + 2;
    const get = (f: Field) => (columns.has(f) ? (cells[columns.get(f)!] ?? "").trim() : "");
    if (cells.every((c) => !c.trim())) return;
    const skip = (reason: string) => void skipped.push({ row, reason });

    const date = parseAuDate(get("date"));
    if (!date) return skip(`can't read the date "${get("date")}"`);
    const ex = parseAmountInput(get("price"));
    const inc = parseAmountInput(get("priceInc"));
    const price = ex != null ? (options.gst === "inc" && !/\bex\b|subtotal/.test(priceHeading) ? exGst(ex) : ex) : inc != null ? exGst(inc) : null;
    if (price == null || price <= 0) return skip(`can't read the price "${get("price") || get("priceInc")}"`);
    const outcome = get("outcome") ? parseOutcome(get("outcome")) : options.outcome ?? null;
    if (!outcome) return skip(get("outcome") ? `don't know the outcome "${get("outcome")}"` : "no outcome");

    const category = get("category") || null;
    const rawSize = get("size");
    const size = rawSize ? parseSize(rawSize, category) : null;
    if (rawSize && !size) warnings.push({ row, reason: `size "${rawSize}" not understood, left blank` });
    const sizeHeading = columns.has("size") ? headings[columns.get("size")!] : "";
    const unit = size ? parseUnit(get("unit")) ?? size.unit ?? parseUnit(sizeHeading) : null;
    if (size && !unit) warnings.push({ row, reason: `size "${rawSize}" has no unit, left blank` });
    const height = Number(/^\d+(\.\d+)?/.exec(get("height"))?.[0] ?? 0) || size?.height || null;
    const access = get("access").toLowerCase();

    quotes.push({
      row,
      date,
      client: get("client") || null,
      title: get("title") || [category ?? "Quote", get("client")].filter(Boolean).join(" for "),
      category,
      price,
      cost: get("cost") ? parseAmountInput(get("cost")) : null,
      size: size && unit ? size.size : null,
      unit: size && unit ? unit : null,
      height: height && height < 100 ? height : null,
      material: get("material") || null,
      access: /hard|difficult|tight|bad|poor/.test(access) ? "hard" : /easy|good/.test(access) ? "easy" : /normal|ok|average|medium/.test(access) ? "normal" : null,
      outcome,
      leadSource: matchKey(get("leadSource"), LEAD_SOURCES),
      clientType: matchKey(get("clientType"), CLIENT_TYPES),
      suburb: get("suburb") || null,
      notes: get("notes") || null,
    });
  });
  return { quotes, skipped, warnings, unknown, problems };
}
