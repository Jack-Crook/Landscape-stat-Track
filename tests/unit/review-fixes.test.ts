import { describe, expect, it } from "vitest";
import { jobFinancials } from "@/lib/finance";
import { isUuid, safeReturnTo } from "@/lib/ids";
import { linesForPrice, parseEditable, subtotalOf } from "@/lib/line-items";
import { isPastDay } from "@/lib/periods";

describe("overdue", () => {
  it("starts the day after, not at midday on the day", () => {
    const due = new Date(2026, 10, 10, 12);
    expect(isPastDay(due, new Date(2026, 10, 10, 18))).toBe(false);
    expect(isPastDay(due, new Date(2026, 10, 11, 0, 1))).toBe(true);
    expect(isPastDay(null, new Date())).toBe(false);
  });
});

describe("ids and return paths", () => {
  it("only accepts real ids", () => {
    expect(isUuid("3f2504e0-4f89-41d3-9a0c-0305e82c3301")).toBe(true);
    for (const bad of ["abc", "", undefined, "3f2504e0-4f89-41d3-9a0c-0305e82c3301'"]) expect(isUuid(bad)).toBe(false);
  });
  it("never sends anyone to another site", () => {
    expect(safeReturnTo("/quotes/new?x=1")).toBe("/quotes/new?x=1");
    for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "", null]) expect(safeReturnTo(bad)).toBeNull();
  });
});

describe("a deposit on a job underway", () => {
  const input = { quotedPrice: "11000.00", invoices: [{ status: "paid", total: "1100.00" }], costLines: [], mileage: [], receipts: [], gstRegistered: true };
  it("doesn't shrink the job's price", () => {
    expect(jobFinancials({ ...input, status: "in_progress" }).priceInc).toBe(1100000);
    expect(jobFinancials({ ...input, status: "completed" }).priceInc).toBe(1100000);
    expect(jobFinancials({ ...input, status: "paid" }).priceInc).toBe(110000);
  });
});

describe("quote lines", () => {
  const line = (description: string, quantity: string, unitPrice: string) => ({ description, quantity, unitPrice });
  it("reads numbers with commas", () => {
    expect(parseEditable([line("Turf", "1,200", "$1,010.50")])).toEqual([{ description: "Turf", quantity: 1200, unitPrice: 1010.5 }]);
  });
  it("fills an empty quote", () => {
    expect(linesForPrice([line("", "1", "")], 485000, "Paving, 40 m²")).toEqual([line("Paving, 40 m²", "1", "4850.00")]);
  });
  it("scales priced lines and lands on the price exactly", () => {
    const out = linesForPrice([line("Labour", "7", "75"), line("Materials", "1", "333.33"), line("", "1", "")], 100000, "x");
    expect(subtotalOf(out)).toBe(100000);
    expect(out[0].quantity).toBe("7");
    expect(Number(out[0].unitPrice)).toBeGreaterThan(75);
    expect(out[2].unitPrice).toBe("");
  });
});
