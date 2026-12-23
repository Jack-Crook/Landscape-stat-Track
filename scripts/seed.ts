/**
 * Fills the database with ~15 months of realistic demo data for the dev user
 * (AUTH_MODE=dev) or a given Clerk user.
 *
 *   npm run db:seed                 # demo org for AUTH_MODE=dev
 *   npm run db:seed -- --reset      # wipe that org's data first
 *   SEED_CLERK_ID=user_abc npm run db:seed   # seed a real (Clerk) user's org
 *
 * Deterministic (seeded random), so screenshots and tests are repeatable.
 */
import { config } from "dotenv";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import * as schema from "../src/db/schema";

config({ path: ".env.local" });
const {
  organisations, users, clients, jobs, quotes, invoices, receipts, receiptItems, costLines, mileageLogs, jobCategories,
} = schema;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema });

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
const money = (n: number) => n.toFixed(2);
const gstOf = (inc: number) => Math.round((inc / 11) * 100) / 100;
const day = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);

const CLERK_ID = process.env.SEED_CLERK_ID ?? "dev-user";

const CATS = ["Lawn mowing", "Garden maintenance", "Landscape construction", "Paving", "Retaining walls", "Turf laying", "Irrigation", "Hedging & pruning", "Planting", "Green waste removal"];

// Suburbs around the Molendinar yard: [suburb, postcode, km from the yard].
const SUBURBS = [
  ["Molendinar", "4214", 3], ["Ashmore", "4214", 5], ["Southport", "4215", 7], ["Broadbeach", "4218", 11], ["Carrara", "4211", 9],
  ["Nerang", "4211", 10], ["Helensvale", "4212", 13], ["Robina", "4226", 15], ["Oxenford", "4210", 16], ["Mudgeeraba", "4213", 17],
  ["Varsity Lakes", "4227", 18], ["Hope Island", "4212", 19], ["Burleigh Heads", "4220", 20], ["Coomera", "4209", 22],
  ["Palm Beach", "4221", 25], ["Pimpama", "4209", 28], ["Currumbin", "4223", 30], ["Tamborine Mountain", "4272", 36],
] as const;
const STREETS = ["Banksia Ct", "Ironbark St", "Wattle Rd", "Grevillea Pl", "Lilly Pilly Dr", "Creek Rd", "Bottlebrush Ave", "Jacaranda St", "Kurrajong Cres", "Paperbark Way", "Tallowwood Dr", "Silky Oak Ct"];
const FIRST = ["Sarah", "Tom", "Priya", "Greg", "Mel", "David", "Emma", "Liam", "Olivia", "Noah", "Chloe", "Jack", "Mia", "Lachlan", "Grace", "Ethan", "Ruby", "Harry", "Zoe", "Cooper", "Isla", "Mason", "Ava", "Hamish", "Leah", "Raj", "Wei", "Fatima", "Nikos", "Bev"];
const LAST = ["Mitchell", "Nguyen", "Harris", "O'Brien", "Chen", "Walker", "Taylor", "Kelly", "Patel", "Singh", "Brown", "Wilson", "Murphy", "Ryan", "Campbell", "Russo", "Edwards", "Clarke", "Hughes", "Papadopoulos"];
const BUSINESSES = ["Hinterland Cafe", "Riverside Childcare", "Coastal Body Corporate", "Seabreeze Apartments BC", "Nerang Medical Centre", "Burleigh Surf Club", "St Kevin's Primary", "Harbour Real Estate", "Pacific Pines Motel", "Robina Dental", "Ray White Robina (rentals)", "Sunset Strata Group"];

// How each lead source performs (log-odds of a yes) and how common it is. These are the "true" patterns the analysis should find.
const LEADS: [key: string, weight: number, effect: number][] = [
  ["referral", 16, 1.2], ["word_of_mouth", 12, 0.8], ["google", 18, 0], ["google_maps", 12, 0.4], ["facebook", 10, -0.2],
  ["instagram", 6, -0.1], ["job_sites", 10, -1.0], ["signage", 6, 0.3], ["letterbox", 6, -0.5], ["website", 4, 0.2],
];
const TYPE_EFFECT: Record<string, number> = { residential: 0, rental: -0.4, commercial: 0.2, body_corporate: -0.6, public: -0.3 };
const AGE_EFFECT: Record<string, number> = { "18-29": -0.5, "30-44": -0.1, "45-59": 0.2, "60-74": 0.5, "75+": 0.4 };
// How he prices each kind of work: price = base x size^slope x height^0.7 x material x access.
// The price guide should find these.
type Kind = { unit: string; size: [number, number]; base: number; slope: number; height?: [number, number]; materials?: [string, number][] };
const WORK: Record<string, Kind> = {
  "Lawn mowing": { unit: "m2", size: [150, 900], base: 4.2, slope: 0.6 },
  "Garden maintenance": { unit: "hours", size: [2, 8], base: 85, slope: 0.95 },
  "Landscape construction": { unit: "m2", size: [20, 120], base: 260, slope: 0.8 },
  Paving: { unit: "m2", size: [10, 70], base: 190, slope: 0.88, materials: [["Concrete pavers", 0.85], ["Travertine", 1.25], ["Sandstone", 1.4]] },
  "Retaining walls": { unit: "m", size: [5, 30], base: 460, slope: 0.86, height: [0.4, 1.4], materials: [["Treated pine sleeper", 0.8], ["Concrete sleeper", 1.1], ["Sandstone blocks", 1.5]] },
  "Turf laying": { unit: "m2", size: [40, 300], base: 42, slope: 0.85, materials: [["Sir Walter buffalo", 1.1], ["Couch", 0.9]] },
  Irrigation: { unit: "m", size: [30, 150], base: 48, slope: 0.85 },
  "Hedging & pruning": { unit: "m", size: [5, 40], base: 26, slope: 0.85, height: [1, 3.5] },
  Planting: { unit: "each", size: [8, 60], base: 24, slope: 0.85 },
  "Green waste removal": { unit: "m3", size: [2, 10], base: 95, slope: 0.8 },
};
const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

const PAY_DAYS: Record<string, [number, number]> = { residential: [1, 14], rental: [7, 25], commercial: [10, 30], body_corporate: [25, 50], public: [14, 35] };
const weighted = <T,>(items: [T, number][]) => {
  let r = rand() * items.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of items) if ((r -= w) <= 0) return v;
  return items[items.length - 1][0];
};

// Items bought over time; base price drifts up ~6%/yr. [name, desc, category, unit, base price, supplier]
const ITEMS = [
  ["Shovel", "CYCLONE SHOVEL RND MOUTH FG", "tools", "each", 39.98, "Bunnings Warehouse"],
  ["Garden mulch", "SCOTTS OSMOCOTE MULCH 50L", "materials", "bag", 12.5, "Bunnings Warehouse"],
  ["Garden mulch", "PINE BARK MULCH BULK m3", "materials", "m3", 68, "Gold Coast Landscape Supplies"],
  ["Turf", "SIR WALTER BUFFALO m2", "plants", "m2", 13.5, "Gold Coast Turf Farm"],
  ["Garden soil", "PREMIUM GARDEN MIX m3", "materials", "m3", 89, "Gold Coast Landscape Supplies"],
  ["Trimmer line", "TRIMMER LINE 2.4MM 15M", "machinery", "each", 6.66, "Bunnings Warehouse"],
  ["Work gloves", "PRO CHOICE NITRILE GLOVES L", "safety", "pack", 19.98, "Bunnings Warehouse"],
  ["Fertiliser", "LAWN SOLUTIONS PREMIUM 4KG", "chemicals", "bag", 34.95, "Bunnings Warehouse"],
  ["Herbicide", "ROUNDUP BIACTIVE 1L", "chemicals", "each", 42.0, "Bunnings Warehouse"],
  ["Pavers", "SANDSTONE PAVER 400X400", "materials", "each", 7.9, "Pavers Plus"],
  ["Sleeper", "TREATED PINE SLEEPER 200X50 2.4M", "materials", "each", 24.5, "Bunnings Warehouse"],
  ["Drip line", "POLY DRIP LINE 13MM 50M", "irrigation", "roll", 64, "Reece Irrigation"],
  ["Mower blade", "VICTA MOWER BLADE SET", "machinery", "set", 29.95, "Mower World"],
  ["Plant", "LILLY PILLY 200MM POT", "plants", "each", 24.95, "Nerang Nursery"],
  ["Rake", "SARAN STEEL RAKE 14T", "tools", "each", 27.5, "Bunnings Warehouse"],
  ["Wheelbarrow", "TRUPER WHEELBARROW 100L", "tools", "each", 129, "Bunnings Warehouse"],
] as const;

// Most suppliers print an ABN; a couple don't, so the "GST credits at risk" check has something to show.
const SUPPLIER_ABN: Record<string, string> = {
  "Bunnings Warehouse": "26008672179",
  "Gold Coast Landscape Supplies": "51824753556",
  "Gold Coast Turf Farm": "40004201307",
  "Reece Irrigation": "26008672179",
  "Mower World": "51824753556",
};

async function main() {
  const reset = process.argv.includes("--reset");
  let user = await db.query.users.findFirst({ where: eq(users.clerkId, CLERK_ID) });
  if (!user) {
    const [org] = await db.insert(organisations).values({ name: "Demo Landscaping", ownerName: "Demo User" }).returning();
    [user] = await db.insert(users).values({ orgId: org.id, clerkId: CLERK_ID, name: "Demo User", email: "demo@example.com" }).returning();
  }
  const orgId = user.orgId;

  if (reset) {
    for (const t of [receipts, invoices, quotes, jobs, clients, jobCategories]) await db.delete(t).where(eq(t.orgId, orgId));
    await db.delete(schema.files).where(eq(schema.files.orgId, orgId));
  } else {
    const existing = await db.query.jobs.findFirst({ where: eq(jobs.orgId, orgId) });
    if (existing) {
      console.log("Org already has data. Re-run with --reset to replace it.");
      await pool.end();
      return;
    }
  }

  await db
    .update(organisations)
    .set({
      name: "RootForce Landscaping",
      ownerName: "Jake Thompson",
      abn: "51824753556",
      email: "jake@rootforce.example",
      phone: "0400 555 999",
      address: "Unit 4, 12 Industrial Ave, Molendinar QLD 4214",
      gstRegistered: true,
      bankAccountName: "RootForce Landscaping",
      bankBsb: "064-000",
      bankAccountNumber: "12345678",
      invoiceNotes: "Thanks for your business! Payment within 14 days please.",
      nextInvoiceNumber: 1,
      nextQuoteNumber: 1,
    })
    .where(eq(organisations.id, orgId));
  await db.insert(jobCategories).values(CATS.map((name) => ({ orgId, name })));

  const now = new Date();
  const start = new Date(now.getFullYear() - 1, now.getMonth() - 3, 1);
  let invNo = 1;
  let quoteNo = 1;
  type C = typeof clients.$inferSelect & { km: number };
  const clientRows: C[] = [];
  const usedNames = new Set<string>();
  const regularUntil = new Map<string, Date>(); // regular service clients → when they stop booking

  async function newClient(when: Date): Promise<C> {
    const clientType = weighted<string>([["residential", 70], ["rental", 10], ["commercial", 8], ["body_corporate", 6], ["public", 4]]);
    let name = "";
    for (let tries = 0; tries < 30 && (!name || usedNames.has(name)); tries++) {
      name = clientType === "residential" ? `${pick(FIRST)} ${pick(LAST)}` : pick(BUSINESSES);
    }
    // Out of business names: this enquiry comes from a homeowner instead.
    for (let tries = 0; usedNames.has(name) && tries < 200; tries++) name = `${pick(FIRST)} ${pick(LAST)}`;
    if (usedNames.has(name)) name = `${pick(FIRST)} ${pick(LAST)}-${pick(LAST)}`;
    usedNames.add(name);
    const [suburb, postcode, km] = pick(SUBURBS);
    const leadSource = weighted(LEADS.map(([k, w]) => [k, w] as [string, number]));
    const referrers = clientRows.filter((c) => c.createdAt < when);
    const [row] = await db
      .insert(clients)
      .values({
        orgId, name, phone: `04${Math.floor(between(10, 99))} 555 ${Math.floor(between(100, 999))}`,
        email: `${name.split(" ")[0].toLowerCase().replace(/\W/g, "")}@example.com`,
        address: `${Math.floor(between(1, 140))} ${pick(STREETS)}, ${suburb} QLD ${postcode}`, suburb, postcode,
        clientType, leadSource: rand() < 0.08 ? null : leadSource,
        referredBy: leadSource === "referral" && referrers.length ? pick(referrers).name : null,
        ageBracket: clientType === "residential" && rand() < 0.85 ? weighted<string>([["18-29", 8], ["30-44", 30], ["45-59", 30], ["60-74", 22], ["75+", 10]]) : null,
        isPreferred: false, createdAt: when,
      })
      .returning();
    const c = { ...row, km };
    clientRows.push(c);
    return c;
  }

  /** Creates a job with costs, mileage, receipts and an invoice, and caches its profit. Returns the job id. */
  async function addJob(d: Date, client: C, category: string, priceEx: number, opts: { recurring?: boolean; hours: number; big: boolean }) {
    const priceInc = priceEx * 1.1;
    const age = (now.getTime() - d.getTime()) / 86_400_000;
    const status = age > 30 ? "paid" : age > 14 ? pick(["paid", "paid", "invoiced"] as const) : age > 4 ? pick(["completed", "invoiced", "in_progress"] as const) : pick(["quoted", "in_progress"] as const);
    const estimated = Math.round(priceEx * between(0.35, 0.6));
    const [job] = await db
      .insert(jobs)
      .values({
        orgId, clientId: client.id, name: `${category}: ${client.name.split(" ")[0]}`, category, siteAddress: client.address, status,
        quotedPrice: money(priceInc), estimatedCost: money(estimated), startDate: d, endDate: opts.big ? day(d, Math.round(between(1, 5))) : d,
        completedAt: ["completed", "invoiced", "paid"].includes(status) ? day(d, opts.big ? 3 : 0) : null, hoursWorked: String(opts.hours),
        isRecurring: !!opts.recurring, recurrenceInterval: opts.recurring ? "fortnightly" : null, createdAt: day(d, -2),
      })
      .returning();

    let costEx = 0;
    const trips = opts.big ? Math.ceil(between(1, 6)) : 1;
    for (let t = 0; t < trips; t++) {
      const km = Math.round(client.km * 2 * between(0.9, 1.15));
      await db.insert(mileageLogs).values({ jobId: job.id, km: String(km), ratePerKm: "0.8800", total: money(km * 0.88), notes: "Yard → site → yard", createdAt: d });
      costEx += km * 0.88;
    }
    if (opts.big && rand() < 0.4) {
      const amt = Math.round(between(300, 1500));
      await db.insert(costLines).values({ jobId: job.id, type: "labour", description: "Labourer (subcontract)", amount: money(amt), gstAmount: money(gstOf(amt)), createdAt: d });
      costEx += amt - gstOf(amt);
    }
    // Labour cost at $38/h for an offsider on some jobs, so per-hour profit varies by work type.
    if (rand() < 0.3) {
      const amt = Math.round(opts.hours * 38);
      await db.insert(costLines).values({ jobId: job.id, type: "labour", description: "Offsider wages", amount: money(amt), gstAmount: "0", createdAt: d });
      costEx += amt;
    }
    const receiptCount = opts.big ? Math.ceil(between(1, 4)) : rand() < 0.15 ? 1 : 0;
    for (let r = 0; r < receiptCount; r++) {
      const rd = new Date(Math.min(day(d, Math.round(between(-2, 2))).getTime(), now.getTime()));
      costEx += await addReceipt(orgId, rd, job.id, opts.big ? 4 : 2);
    }

    if (["invoiced", "paid"].includes(status)) {
      const issue = day(d, opts.big ? 4 : 1);
      const paid = status === "paid";
      const [lo, hi] = PAY_DAYS[client.clientType ?? "residential"];
      await db.insert(invoices).values({
        orgId, jobId: job.id, clientId: client.id, number: `INV-${String(invNo++).padStart(4, "0")}`, status: paid ? "paid" : "sent", issueDate: issue,
        dueDate: day(issue, 14), lineItems: [{ description: job.name, quantity: 1, unitPrice: priceEx }], subtotal: money(priceEx), gstAmount: money(priceEx * 0.1),
        total: money(priceInc), amountPaid: paid ? money(priceInc) : "0", paidAt: paid ? day(issue, Math.round(between(lo, hi))) : null, sentAt: issue,
      });
    }
    await db.update(jobs).set({ actualCost: money(costEx), profit: money(priceEx - costEx) }).where(eq(jobs.id, job.id));
    return job.id;
  }

  const BIG = ["Landscape construction", "Paving", "Retaining walls", "Turf laying", "Irrigation"];
  const SERVICE = ["Lawn mowing", "Garden maintenance", "Hedging & pruning"];
  const hadWork = new Set<string>();

  for (let d = new Date(start); d < now; d = day(d, 1)) {
    if (d.getDay() === 0) continue;
    const m = d.getMonth();
    const season = [8, 9, 10].includes(m) ? 0.2 : [5, 6, 7].includes(m) ? -0.2 : 0;

    // Regular service visits (fortnightly) for clients who signed up and haven't lapsed.
    for (const c of clientRows) {
      const until = regularUntil.get(c.id);
      if (!until || d > until) continue;
      const sinceStart = Math.round((d.getTime() - c.createdAt.getTime()) / 86_400_000);
      if (sinceStart > 0 && sinceStart % 14 === 0) {
        const category = rand() < 0.75 ? "Lawn mowing" : "Garden maintenance";
        await addJob(d, c, category, Math.round(between(90, 220) * (c.clientType === "body_corporate" ? 2.5 : 1)), { recurring: true, hours: Math.round(between(1, 3) * 2) / 2, big: false });
        hadWork.add(c.id);
      }
    }

    // New enquiries: 0–2 a day, busier in spring/summer.
    const enquiries = (rand() < ([8, 9, 10, 11, 0, 1].includes(m) ? 0.6 : 0.38) ? 1 : 0) + (rand() < 0.12 ? 1 : 0);
    for (let e = 0; e < enquiries; e++) {
      const existing = clientRows.filter((c) => hadWork.has(c.id));
      const returning = existing.length > 4 && rand() < 0.3;
      const client = returning ? pick(existing) : await newClient(day(d, -1));
      const category = pick(CATS);
      const big = BIG.includes(category);
      const haggle = client.leadSource === "job_sites" ? 0.85 : 1;
      const kind = WORK[category];
      const size = Math.round(Math.exp(between(Math.log(kind.size[0]), Math.log(kind.size[1]))));
      const height = kind.height ? Math.round(between(...kind.height) * 10) / 10 : null;
      const [material, dearer] = kind.materials ? pick(kind.materials) : [null, 1];
      const access = weighted<string>([["easy", 25], ["normal", 50], ["hard", 25]]);
      const usual = kind.base * size ** kind.slope * (height ? (height / (kind.height![0] + kind.height![1]) * 2) ** 0.7 : 1) * dearer * ({ easy: 0.92, hard: 1.18 }[access] ?? 1);
      // How far above or below his own usual price he went, on the day.
      const markup = normal() * 0.14;
      const priceEx = Math.max(60, Math.round(usual * Math.exp(markup) * haggle));
      const described = rand() < 0.85; // he doesn't always write the size down
      const hours = Math.max(1, Math.round((usual / 75) * between(0.4, 0.6)));
      const estimated = Math.round(usual * between(0.45, 0.62));
      const lines = [
        { description: `${category}: labour`, quantity: hours, unitPrice: 75 },
        { description: `${category}: materials & supply`, quantity: 1, unitPrice: Math.max(0, priceEx - hours * 75) },
      ];
      const sub = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
      const sentAt = day(d, 0);
      const z =
        -0.1 + (LEADS.find(([k]) => k === client.leadSource)?.[2] ?? 0) + (TYPE_EFFECT[client.clientType ?? "residential"] ?? 0) +
        (AGE_EFFECT[client.ageBracket ?? ""] ?? 0) - 0.55 * Math.log2(Math.max(sub, 100) / 1000) + (returning ? 1.0 : 0) - 5 * Math.log((sub / usual)) + (client.km > 25 ? -0.5 : 0) + season;
      const won = rand() < 1 / (1 + Math.exp(-z));
      const ageDays = (now.getTime() - d.getTime()) / 86_400_000;
      const status = ageDays < 10 ? (rand() < 0.2 ? "draft" : "sent") : won ? "accepted" : rand() < 0.6 ? "declined" : "no_response";
      const [quote] = await db
        .insert(quotes)
        .values({
          orgId, clientId: client.id, number: `Q-${String(quoteNo++).padStart(4, "0")}`, title: `${category} for ${client.name.split(" ")[0]}`, category,
          estimatedCost: money(estimated), lineItems: JSON.stringify(lines), subtotal: money(sub), gstAmount: money(sub * 0.1), total: money(sub * 1.1),
          workSize: described ? String(size) : null, workUnit: described ? kind.unit : null, workHeight: described && height ? String(height) : null,
          material: described ? material : null, siteAccess: described ? access : null,
          status, sentAt: status === "draft" ? null : sentAt, respondedAt: ["accepted", "declined", "no_response"].includes(status) ? day(sentAt, Math.round(between(1, 10))) : null,
          createdAt: day(sentAt, -1),
        })
        .returning();
      if (status !== "accepted") continue;
      const jobDay = day(d, Math.round(between(3, 12)));
      if (jobDay >= now) continue;
      const jobId = await addJob(jobDay, client, category, Math.round(sub), { hours, big });
      await db.update(quotes).set({ jobId }).where(eq(quotes.id, quote.id));
      hadWork.add(client.id);
      // Some maintenance wins turn into a fortnightly service; a quarter of those lapse later.
      if (SERVICE.includes(category) && !regularUntil.has(client.id) && rand() < 0.45) {
        regularUntil.set(client.id, rand() < 0.3 ? day(jobDay, Math.round(between(60, 240))) : day(now, 30));
      }
    }
  }
  // A few booked jobs in the next fortnight.
  for (let i = 1; i <= 5; i++) {
    const c = pick(clientRows);
    const category = pick(CATS);
    await db.insert(jobs).values({
      orgId, clientId: c.id, name: `${category}: ${c.name.split(" ")[0]}`, category, siteAddress: c.address, status: i < 3 ? "in_progress" : "quoted",
      quotedPrice: money(Math.round(between(150, 2500)) * 1.1), startDate: day(now, i * 2 + 1), hoursWorked: null,
    });
  }

  // General business receipts: fuel weekly, the odd tool, phone, insurance.
  for (let d = new Date(start); day(d, 3) < now; d = day(d, 7)) {
    const litres = between(40, 70);
    const price = 1.85 + (d.getTime() - start.getTime()) / (365 * 86_400_000) * 0.12 + between(-0.1, 0.1);
    const total = Math.round(litres * price * 100) / 100;
    const [r] = await db
      .insert(receipts)
      .values({ orgId, vendor: pick(["Ampol", "BP", "Shell"]), date: day(d, 1), total: money(total), gstAmount: money(gstOf(total)), subtotal: money(total - gstOf(total)), category: "fuel", status: "confirmed", vendorAbn: "40004201307", paymentMethod: "card", isTaxInvoice: true })
      .returning();
    await db.insert(receiptItems).values({ orgId, receiptId: r.id, description: "U91 UNLEADED", itemName: "Unleaded petrol", category: "fuel", quantity: litres.toFixed(2), unit: "L", unitPrice: price.toFixed(4), total: money(total), gstAmount: money(gstOf(total)) });
    if (rand() < 0.2) await addReceipt(orgId, day(d, 3), null, 3);
  }
  // A capital purchase and a couple waiting for review.
  const [mower] = await db
    .insert(receipts)
    .values({ orgId, vendor: "Mower World", date: day(now, -60), total: "2499.00", gstAmount: "227.18", subtotal: "2271.82", category: "machinery", isCapital: true, status: "confirmed", vendorAbn: "26008672179" })
    .returning();
  await db.insert(receiptItems).values({ orgId, receiptId: mower.id, description: "HONDA HRU196 BUFFALO PRO MOWER", itemName: "Lawn mower", brand: "Honda", category: "machinery", quantity: "1", unit: "each", unitPrice: "2499.0000", total: "2499.00", gstAmount: "227.18" });

  await db.update(organisations).set({ nextInvoiceNumber: invNo, nextQuoteNumber: quoteNo }).where(eq(organisations.id, orgId));
  const counts = await Promise.all([jobs, invoices, receipts, receiptItems, quotes].map((t) => db.$count(t, eq(t.orgId, orgId))));
  console.log(`Seeded: ${counts[0]} jobs, ${counts[1]} invoices, ${counts[2]} receipts (${counts[3]} items), ${counts[4]} quotes.`);
  await pool.end();
}

/** One supplier receipt with 1–n items. Returns its ex-GST total. */
async function addReceipt(orgId: string, date: Date, jobId: string | null, maxItems: number) {
  const supplier = pick(ITEMS)[5];
  const pool_ = ITEMS.filter((i) => i[5] === supplier);
  const n = Math.max(1, Math.ceil(between(0, Math.min(maxItems, pool_.length))));
  const chosen = [...pool_].sort(() => rand() - 0.5).slice(0, n);
  const years = (date.getTime() - new Date(2025, 0, 1).getTime()) / (365 * 86_400_000);
  const lines = chosen.map(([name, desc, category, unit, base]) => {
    const qty = unit === "m2" ? Math.round(between(20, 120)) : unit === "m3" ? Math.round(between(1, 6)) : unit === "each" && base < 15 ? Math.round(between(4, 40)) : Math.ceil(between(1, 4));
    const unitPrice = Math.round(base * (1 + 0.06 * years) * between(0.97, 1.03) * 100) / 100;
    const total = Math.round(qty * unitPrice * 100) / 100;
    return { name, desc, category, unit, qty, unitPrice, total, gst: gstOf(total) };
  });
  const total = Math.round(lines.reduce((s, l) => s + l.total, 0) * 100) / 100;
  const gst = Math.round(lines.reduce((s, l) => s + l.gst, 0) * 100) / 100;
  const [r] = await db
    .insert(receipts)
    .values({
      orgId, jobId, vendor: supplier, date, total: money(total), gstAmount: money(gst), subtotal: money(total - gst), category: lines[0].category,
      status: "confirmed", vendorAbn: SUPPLIER_ABN[supplier] ?? null, paymentMethod: pick(["card", "card", "account"]), isTaxInvoice: true,
    })
    .returning();
  await db.insert(receiptItems).values(
    lines.map((l, position) => ({
      orgId, receiptId: r.id, position, description: l.desc, itemName: l.name, category: l.category, quantity: String(l.qty), unit: l.unit,
      unitPrice: l.unitPrice.toFixed(4), total: money(l.total), gstAmount: money(l.gst),
    }))
  );
  return total - gst;
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
