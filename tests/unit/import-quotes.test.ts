import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "@/lib/csv";
import { parseAuDate, parseOutcome, parseSize, parseUnit, readQuotes } from "@/lib/import/quotes";

describe("parseCsv", () => {
  it("reads quoted cells, line breaks and either line ending", () => {
    expect(parseCsv('\uFEFFa,b\r\n"1,200","say ""hi""\nthere"\n3,\n')).toEqual([["a", "b"], ["1,200", 'say "hi"\nthere'], ["3", ""]]);
    expect(parseCsv("")).toEqual([]);
  });
  it("round trips what the app exports", () => {
    expect(parseCsv(toCsv(["x"], [['5" pipe, 3 m'], ["b"]]))).toEqual([["x"], ['5" pipe, 3 m'], ["b"]]);
  });
});

describe("reading past quotes", () => {
  it("reads the template", () => {
    const r = readQuotes(parseCsv(readFileSync("scripts/quotes-template.csv", "utf8")));
    expect(r.problems).toEqual([]);
    expect([r.unknown, r.skipped, r.warnings]).toEqual([[], [], []]);
    expect(r.quotes[0]).toMatchObject({ client: "Example Client", category: "Retaining walls", price: 485000, cost: 260000, size: 12, unit: "m", height: 0.8, access: "hard", outcome: "accepted", leadSource: "referral", clientType: "residential" });
    expect(r.quotes[0].date.getMonth()).toBe(2);
    expect(r.quotes[1]).toMatchObject({ unit: "m2", height: null, outcome: "declined", leadSource: "google" });
  });

  it("asks about GST instead of guessing", () => {
    const t = [["Date", "Price", "Won"], ["1/2/2026", "$1,100", "yes"]];
    expect(readQuotes(t).problems[0]).toContain("include GST");
    expect(readQuotes(t, { gst: "inc" }).quotes[0].price).toBe(100000);
    expect(readQuotes(t, { gst: "ex" }).quotes[0].price).toBe(110000);
    expect(readQuotes([["Date", "Total inc GST", "Won"], t[1]]).quotes[0].price).toBe(100000);
  });

  it("leaves out what it can't read and says why", () => {
    const r = readQuotes([["Date", "Price ex GST", "Result", "Size"], ["31/2/2026", "5", "won", ""], ["1/2/2026", "ask", "won", ""], ["1/2/2026", "50", "maybe", ""], ["", "", "", ""], ["1/2/2026", "50", "lost", "big"]]);
    expect(r.skipped.map((s) => s.row)).toEqual([2, 3, 4]);
    expect(r.quotes).toHaveLength(1);
    expect(r.warnings).toEqual([{ row: 6, reason: 'size "big" not understood, left blank' }]);
  });

  it("needs an outcome, from a column or for the whole list", () => {
    const t = [["Date", "Price ex GST"], ["1/2/2026", "50"]];
    expect(readQuotes(t).problems[0]).toContain("outcome");
    expect(readQuotes(t, { outcome: "accepted" }).quotes[0].outcome).toBe("accepted");
  });

  it("reads sizes the way people write them", () => {
    expect(parseSize("12m x 0.8m", "Retaining walls")).toEqual({ size: 12, unit: "m", height: 0.8 });
    expect(parseSize("4 x 5", "Paving")).toEqual({ size: 20, unit: "m2", height: null });
    expect(parseSize("1,250 sqm", "Turf")).toEqual({ size: 1250, unit: "m2", height: null });
    expect(parseSize("40", null)).toEqual({ size: 40, unit: null, height: null });
    expect(parseSize("about 40", null)).toBeNull();
    expect([parseUnit("m²"), parseUnit("LM"), parseUnit("Hrs"), parseUnit("cubic metres"), parseUnit("acres")]).toEqual(["m2", "m", "hours", "m3", null]);
  });

  it("reads Australian dates and outcomes", () => {
    expect(parseAuDate("3/4/26")).toEqual(new Date(2026, 3, 3, 12));
    expect(parseAuDate("2026-04-03")).toEqual(new Date(2026, 3, 3, 12));
    expect(parseAuDate("13/13/2026")).toBeNull();
    expect([parseOutcome("Won"), parseOutcome("N"), parseOutcome("no reply"), parseOutcome("pending")]).toEqual(["accepted", "declined", "no_response", null]);
  });
});
