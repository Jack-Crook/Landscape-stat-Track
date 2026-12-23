import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { costLines, invoices, jobs, mileageLogs, organisations, receipts } from "@/db/schema";
import { jobFinancials } from "@/lib/finance";
import { fromCents, toCents } from "@/lib/money";
import { addDays, addMonths } from "@/lib/periods";

type Conn = typeof db | Tx;

/**
 * Recomputes a job's cached `actualCost` and `profit` (both GST-exclusive) from
 * its cost lines, mileage, confirmed receipts and invoices. Call after anything
 * that changes a job's money. Reports read the live calculation; the cached
 * columns keep lists fast.
 */
export async function recomputeJobTotals(jobId: string, conn: Conn = db) {
  const job = await conn.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  if (!job) return;
  const [lines, miles, recs, invs, org] = await Promise.all([
    conn.select().from(costLines).where(eq(costLines.jobId, jobId)),
    conn.select().from(mileageLogs).where(eq(mileageLogs.jobId, jobId)),
    conn
      .select({ status: receipts.status, total: receipts.total, gstAmount: receipts.gstAmount })
      .from(receipts)
      .where(and(eq(receipts.jobId, jobId), eq(receipts.status, "confirmed"))),
    conn.select({ status: invoices.status, total: invoices.total }).from(invoices).where(eq(invoices.jobId, jobId)),
    conn.query.organisations.findFirst({ where: eq(organisations.id, job.orgId), columns: { gstRegistered: true } }),
  ]);

  const f = jobFinancials({
    status: job.status,
    quotedPrice: job.quotedPrice,
    invoices: invs,
    costLines: lines,
    mileage: miles,
    receipts: recs,
    gstRegistered: org?.gstRegistered ?? true,
  });

  await conn
    .update(jobs)
    .set({
      actualCost: fromCents(f.costs.total),
      profit: f.hasPrice ? fromCents(f.profit) : null,
      updatedAt: new Date(),
    })
    .where(eq(jobs.id, jobId));
}

function nextOccurrence(from: Date, interval: string) {
  if (interval === "weekly") return addDays(from, 7);
  if (interval === "fortnightly") return addDays(from, 14);
  return addMonths(from, 1);
}

/** A finished visit of a recurring job books the next one, once. */
export async function bookNextVisit(job: typeof jobs.$inferSelect, conn: Conn = db) {
  if (!job.isRecurring || !job.recurrenceInterval) return;
  const existing = await conn.query.jobs.findFirst({ where: eq(jobs.parentJobId, job.id), columns: { id: true } });
  if (existing) return;
  await conn.insert(jobs).values({
    orgId: job.orgId,
    clientId: job.clientId,
    name: job.name,
    description: job.description,
    category: job.category,
    siteAddress: job.siteAddress,
    quotedPrice: job.quotedPrice,
    estimatedCost: job.estimatedCost,
    status: "quoted",
    startDate: nextOccurrence(job.startDate ?? new Date(), job.recurrenceInterval),
    isRecurring: true,
    recurrenceInterval: job.recurrenceInterval,
    parentJobId: job.id,
  });
}

/**
 * True when the invoices so far are only a deposit: they come to less than the price, and all
 * went out before the work was finished. A smaller invoice sent afterwards is a discount.
 */
export function onlyDeposits(job: { status: string; quotedPrice: string | null; completedAt: Date | null }, issued: { total: string; createdAt: Date }[]) {
  const billed = issued.reduce((s, i) => s + toCents(i.total), 0);
  if (billed >= toCents(job.quotedPrice) * 0.99) return false;
  if (job.status === "quoted" || job.status === "in_progress") return true;
  return job.status === "completed" && !!job.completedAt && issued.every((i) => i.createdAt < job.completedAt!);
}

/**
 * Moves a job's status to match its invoices (sent: invoiced, all paid: paid) and refreshes
 * its totals. A deposit leaves the status alone, and a job whose
 * only invoice was voided or deleted goes back to completed.
 */
export async function syncJobStatus(jobId: string | null | undefined) {
  if (!jobId) return;
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  if (!job) return;
  const rows = await db.select({ status: invoices.status, total: invoices.total, createdAt: invoices.createdAt }).from(invoices).where(and(eq(invoices.jobId, jobId), ne(invoices.status, "void")));
  const issued = rows.filter((r) => r.status !== "draft");

  let status = job.status;
  if (issued.length === 0) {
    if (job.status === "invoiced" || job.status === "paid") status = "completed";
  } else if (!onlyDeposits(job, issued)) {
    status = rows.every((r) => r.status === "paid") ? "paid" : "invoiced";
  }
  if (status !== job.status) {
    await db.update(jobs).set({ status, completedAt: job.completedAt ?? new Date(), updatedAt: new Date() }).where(eq(jobs.id, jobId));
    await bookNextVisit(job);
  }
  await recomputeJobTotals(jobId);
}

/** Recompute every job in an org (after a GST-registration change, say). */
export async function recomputeAllJobs(orgId: string) {
  const rows = await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.orgId, orgId));
  for (const r of rows) await recomputeJobTotals(r.id);
}

/** Fetches one job with everything the detail page shows. Null if not in this org. */
export async function getJobDetail(orgId: string, jobId: string) {
  const job = await db.query.jobs.findFirst({
    where: and(eq(jobs.id, jobId), eq(jobs.orgId, orgId)),
    with: {
      client: true,
      costLines: { orderBy: (c, { desc }) => desc(c.createdAt) },
      mileageLogs: { orderBy: (m, { desc }) => desc(m.createdAt) },
      receipts: { orderBy: (r, { desc }) => desc(r.date) },
      invoices: { orderBy: (i, { desc }) => desc(i.createdAt) },
      quotes: { columns: { id: true, number: true, title: true, total: true, status: true } },
      photos: { orderBy: (p, { desc }) => desc(p.createdAt) },
    },
  });
  return job ?? null;
}
