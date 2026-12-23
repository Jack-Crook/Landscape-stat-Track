export const JOB_STATUSES = ["quoted", "in_progress", "completed", "invoiced", "paid"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_STATUS_LABELS: Record<string, string> = {
  quoted: "Quoted",
  in_progress: "In progress",
  completed: "Completed",
  invoiced: "Invoiced",
  paid: "Paid",
};

/** Tone names map to pill styles in components/kit/pill.tsx. */
export type Tone = "gray" | "blue" | "green" | "orange" | "red" | "purple" | "teal" | "yellow";

export const JOB_STATUS_TONES: Record<string, Tone> = {
  quoted: "yellow",
  in_progress: "blue",
  completed: "teal",
  invoiced: "purple",
  paid: "green",
};

export const QUOTE_STATUSES = ["draft", "sent", "accepted", "declined", "no_response"] as const;

export const QUOTE_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  no_response: "No response",
};

export const QUOTE_STATUS_TONES: Record<string, Tone> = {
  draft: "gray",
  sent: "blue",
  accepted: "green",
  declined: "red",
  no_response: "yellow",
};

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  sent: "Awaiting payment",
  paid: "Paid",
  void: "Void",
};

export const INVOICE_STATUS_TONES: Record<string, Tone> = {
  draft: "gray",
  sent: "blue",
  paid: "green",
  void: "red",
};

export const COST_TYPES = ["materials", "labour", "travel", "other"] as const;

export const COST_TYPE_LABELS: Record<string, string> = {
  materials: "Materials",
  labour: "Labour",
  travel: "Travel",
  other: "Other",
};

/**
 * Expense categories used for receipt items. The receipt scanner is told to pick
 * one of these keys per line, so they double as the analytics dimensions.
 * `deductible: false` marks spending that is usually not a business deduction.
 */
export const EXPENSE_CATEGORIES = [
  { key: "materials", label: "Materials", hint: "Soil, mulch, sand, gravel, pavers, timber, sleepers, concrete" },
  { key: "plants", label: "Plants & turf", hint: "Plants, trees, seedlings, seed, turf rolls" },
  { key: "tools", label: "Tools", hint: "Shovels, rakes, wheelbarrows, power tools, hand tools" },
  { key: "machinery", label: "Machinery parts & repairs", hint: "Mower blades, trimmer line, oil, filters, servicing" },
  { key: "equipment_hire", label: "Equipment hire", hint: "Excavator, bobcat, trailer, skip bin hire" },
  { key: "fuel", label: "Fuel", hint: "Petrol, diesel, 2-stroke" },
  { key: "vehicle", label: "Vehicle", hint: "Rego, servicing, tyres, tolls, parking" },
  { key: "chemicals", label: "Fertiliser & chemicals", hint: "Fertiliser, herbicide, pesticide, wetting agent" },
  { key: "irrigation", label: "Irrigation & plumbing", hint: "Pipe, fittings, drippers, timers, valves" },
  { key: "safety", label: "Safety & PPE", hint: "Gloves, boots, glasses, ear muffs, hi-vis" },
  { key: "consumables", label: "Consumables", hint: "Bags, ties, stakes, tape, screws, batteries" },
  { key: "waste", label: "Waste & tip fees", hint: "Green waste, tip fees, skip collection" },
  { key: "subcontractor", label: "Subcontractors", hint: "Contract labour, other trades" },
  { key: "office", label: "Office & phone", hint: "Phone, software, printing, stationery, advertising" },
  { key: "insurance", label: "Insurance & licences", hint: "Public liability, licences, memberships" },
  { key: "food", label: "Food & drink", hint: "Meals, coffee (usually not deductible)", deductible: false },
  { key: "other", label: "Other", hint: "Anything else" },
] as const satisfies ReadonlyArray<{ key: string; label: string; hint: string; deductible?: boolean }>;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["key"];

export const EXPENSE_CATEGORY_KEYS = EXPENSE_CATEGORIES.map((c) => c.key) as [ExpenseCategory, ...ExpenseCategory[]];

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  EXPENSE_CATEGORIES.map((c) => [c.key, c.label])
);

export function isDeductibleCategory(key: string | null | undefined): boolean {
  const c = EXPENSE_CATEGORIES.find((x) => x.key === key);
  return !c || !("deductible" in c) || c.deductible !== false;
}

/** Starter job categories for a landscaping business; orgs can add their own. */
export const DEFAULT_JOB_CATEGORIES = [
  "Lawn mowing",
  "Garden maintenance",
  "Landscape construction",
  "Paving",
  "Retaining walls",
  "Turf laying",
  "Irrigation",
  "Hedging & pruning",
  "Planting",
  "Green waste removal",
  "Design",
  "Other",
];

export const RECURRENCE_LABELS: Record<string, string> = {
  weekly: "Weekly",
  fortnightly: "Fortnightly",
  monthly: "Monthly",
};

export const PAYMENT_METHODS = ["card", "cash", "eftpos", "bank_transfer", "account", "other"] as const;
export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  card: "Card",
  cash: "Cash",
  eftpos: "EFTPOS",
  bank_transfer: "Bank transfer",
  account: "Trade account",
  other: "Other",
};

export const DEFAULT_TAX_RATE = 0.1; // 10% AU GST
export const DEFAULT_MILEAGE_RATE = 0.88; // ATO cents-per-km rate (2024–25 and 2025–26)
export const AU_FINANCIAL_YEAR_START_MONTH = 7; // July

// ─── Customer details for analysis ───────────────────────────────────────────

export const LEAD_SOURCES = [
  { key: "referral", label: "Referral from a client" },
  { key: "word_of_mouth", label: "Word of mouth" },
  { key: "google", label: "Google search" },
  { key: "google_maps", label: "Google Maps / reviews" },
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
  { key: "job_sites", label: "Hipages / Airtasker" },
  { key: "signage", label: "Ute or site signage" },
  { key: "letterbox", label: "Flyer / letterbox drop" },
  { key: "website", label: "RootForce website" },
  { key: "other", label: "Other" },
] as const;

export const LEAD_SOURCE_LABELS: Record<string, string> = Object.fromEntries(LEAD_SOURCES.map((s) => [s.key, s.label]));

export const CLIENT_TYPES = [
  { key: "residential", label: "Homeowner" },
  { key: "rental", label: "Landlord / property manager" },
  { key: "commercial", label: "Business" },
  { key: "body_corporate", label: "Body corporate / strata" },
  { key: "public", label: "School, council or club" },
] as const;

export const CLIENT_TYPE_LABELS: Record<string, string> = Object.fromEntries(CLIENT_TYPES.map((s) => [s.key, s.label]));

/** Brackets only: enough for analysis without storing anyone's birth date. */
export const AGE_BRACKETS = [
  { key: "18-29", label: "18–29" },
  { key: "30-44", label: "30–44" },
  { key: "45-59", label: "45–59" },
  { key: "60-74", label: "60–74" },
  { key: "75+", label: "75+" },
] as const;

export const AGE_BRACKET_LABELS: Record<string, string> = Object.fromEntries(AGE_BRACKETS.map((s) => [s.key, s.label]));

// ─── The work on a quote, for the price model ────────────────────────────────

export const WORK_UNITS = [
  { key: "m2", label: "m²" },
  { key: "m", label: "metres" },
  { key: "m3", label: "m³" },
  { key: "hours", label: "hours" },
  { key: "each", label: "items" },
] as const;
export const WORK_UNIT_KEYS = ["m2", "m", "m3", "hours", "each"] as const;
export const WORK_UNIT_LABELS: Record<string, string> = Object.fromEntries(WORK_UNITS.map((s) => [s.key, s.label]));

export const SITE_ACCESS = [
  { key: "easy", label: "Easy" },
  { key: "normal", label: "Normal" },
  { key: "hard", label: "Hard" },
] as const;
export const SITE_ACCESS_KEYS = ["easy", "normal", "hard"] as const;
