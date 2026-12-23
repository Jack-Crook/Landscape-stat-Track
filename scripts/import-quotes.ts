/**
 * Loads past quotes or jobs from a spreadsheet saved as CSV, so the price guide and win chance
 * have something to learn from.
 *
 *   npm run import:quotes -- past-quotes.csv                 # look only: what it read, how good the models would be
 *   npm run import:quotes -- past-quotes.csv --commit        # save it
 *
 *   --gst inc|ex            whether the price column includes GST, if its heading doesn't say
 *   --outcome accepted      for a list with no outcome column, like finished jobs
 *   --user <clerk id>       whose business, when the database has more than one
 *
 * scripts/quotes-template.csv shows the columns. Running it twice doesn't add anything twice.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { config } from "dotenv";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { fitPriceModel } from "../src/lib/analytics/price-model";
import { parseCsv } from "../src/lib/csv";
import { lineItemTotals } from "../src/lib/gst";
import { readQuotes, type ImportOptions } from "../src/lib/import/quotes";
import { fromCents, toCents } from "../src/lib/money";

process.env.TZ = process.env.APP_TIMEZONE || "Australia/Brisbane";
config({ path: ".env.local" });

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { commit: { type: "boolean" }, gst: { type: "string" }, outcome: { type: "string" }, user: { type: "string" } },
});
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};
const file = positionals[0] ?? fail("Which file? npm run import:quotes -- past-quotes.csv");
if (args.gst && !["inc", "ex"].includes(args.gst)) fail("--gst is inc or ex.");
if (args.outcome && !["accepted", "declined", "no_response"].includes(args.outcome)) fail("--outcome is accepted, declined or no_response.");

const plain = (s: string | null) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const pct = (n: number) => `${(n * 100).toFixed(0)}%`;

async function main() {
  const read = readQuotes(parseCsv(readFileSync(file, "utf8")), { gst: args.gst, outcome: args.outcome } as ImportOptions);
  if (read.unknown.length) console.log(`Columns not used: ${read.unknown.join(", ")}`);
  if (read.problems.length) fail(read.problems.join("\n"));
  const { quotes, skipped, warnings } = read;
  for (const s of skipped) console.log(`Row ${s.row} left out: ${s.reason}`);
  for (const w of warnings) console.log(`Row ${w.row}: ${w.reason}`);

  const won = quotes.filter((q) => q.outcome === "accepted").length;
  console.log(`\n${quotes.length} quotes read, ${skipped.length} left out. ${won} won, ${quotes.length - won} not.`);
  console.log(`With a category: ${quotes.filter((q) => q.category).length}. With a size: ${quotes.filter((q) => q.size).length}. With a material: ${quotes.filter((q) => q.material).length}.`);
  const model = fitPriceModel(
    quotes.map((q) => ({ id: String(q.row), category: q.category, size: q.size, unit: q.unit, height: q.height, material: q.material, access: q.access, price: q.price / 100, date: q.date.getTime() })),
    Date.now()
  );
  if (model) {
    console.log(`Price guide on this data: usually within ${pct(model.typicalError)}. Going by category alone: ${pct(model.baselineError)}.`);
    for (const c of model.byCategory) console.log(`  ${c.category}: ${c.quotes} quotes, ${c.sized} with a size, usually within ${pct(c.typicalError)}`);
  } else console.log("Not enough quotes with a category for a price guide yet.");

  if (!args.commit) return console.log("\nNothing saved. Add --commit to save these.");

  const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? fail("DATABASE_URL isn't set.") });
  const db = drizzle(pool, { schema });
  try {
    const orgs = args.user
      ? await db.select({ id: schema.users.orgId }).from(schema.users).where(eq(schema.users.clerkId, args.user))
      : await db.select({ id: schema.organisations.id }).from(schema.organisations);
    if (orgs.length !== 1) return fail(orgs.length ? "More than one business here. Say whose with --user <clerk id>." : "No business found. Sign in to the app once first.");
    const orgId = orgs[0].id;

    const added = await db.transaction(async (tx) => {
      // Locked, so quote numbers can't clash with one being made in the app.
      const [org] = await tx.select().from(schema.organisations).where(eq(schema.organisations.id, orgId)).for("update");
      const clients = new Map((await tx.select().from(schema.clients).where(eq(schema.clients.orgId, orgId))).map((c) => [plain(c.name), c.id]));
      const sameQuote = (title: string, date: Date, cents: number) => `${plain(title)}|${date.toDateString()}|${cents}`;
      const existing = new Set((await tx.select().from(schema.quotes).where(eq(schema.quotes.orgId, orgId))).map((q) => sameQuote(q.title, q.sentAt ?? q.createdAt, toCents(q.subtotal))));
      let number = org.nextQuoteNumber;
      let count = 0;
      for (const q of quotes) {
        if (existing.has(sameQuote(q.title, q.date, q.price))) continue;
        let clientId = q.client ? clients.get(plain(q.client)) ?? null : null;
        if (q.client && !clientId) {
          const [c] = await tx
            .insert(schema.clients)
            .values({ orgId, name: q.client, leadSource: q.leadSource, clientType: q.clientType, suburb: q.suburb, createdAt: q.date })
            .returning({ id: schema.clients.id });
          clientId = c.id;
          clients.set(plain(q.client), c.id);
        }
        const lines = [{ description: q.title, quantity: 1, unitPrice: q.price / 100 }];
        const totals = lineItemTotals(lines, org.gstRegistered);
        await tx.insert(schema.quotes).values({
          orgId,
          clientId,
          number: `Q-${String(number++).padStart(4, "0")}`,
          title: q.title,
          category: q.category,
          estimatedCost: q.cost == null ? null : fromCents(q.cost),
          lineItems: JSON.stringify(lines),
          workSize: q.size == null ? null : String(q.size),
          workUnit: q.unit,
          workHeight: q.height == null ? null : String(q.height),
          material: q.material,
          siteAccess: q.access,
          subtotal: fromCents(totals.subtotal),
          gstAmount: fromCents(totals.gst),
          total: fromCents(totals.total),
          status: q.outcome,
          notes: q.notes,
          sentAt: q.date,
          respondedAt: q.date,
          createdAt: q.date,
        });
        count++;
      }
      await tx.update(schema.organisations).set({ nextQuoteNumber: number }).where(and(eq(schema.organisations.id, orgId)));
      return count;
    });
    console.log(`\nSaved ${added} quotes${added < quotes.length ? `. ${quotes.length - added} were already there` : ""}.`);
  } finally {
    await pool.end();
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
