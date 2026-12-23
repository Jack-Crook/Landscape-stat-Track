/** Pulls the suburb and postcode off the end of an Australian address. */
const AU_TAIL = /(?:^|,)\s*([A-Za-z0-9][A-Za-z0-9' .-]*?)\s+(QLD|NSW|VIC|SA|WA|TAS|NT|ACT)\.?\s+(\d{4})\s*$/i;

export function parseAuAddress(address: string | null | undefined): { suburb: string; state: string; postcode: string } | null {
  if (!address) return null;
  const m = address.trim().match(AU_TAIL);
  if (!m) return null;
  // "27 Wattle Rd Nerang" without a comma: keep only the last word or two that aren't a street.
  let suburb = m[1].trim();
  const streetWords = /\b(st|street|rd|road|ave|avenue|ct|court|pl|place|dr|drive|cres|crescent|tce|terrace|way|ln|lane|pde|parade|cct|circuit|hwy|esplanade|blvd)\b\.?\s+/i;
  const split = suburb.split(streetWords);
  suburb = split[split.length - 1].trim();
  return { suburb: titleCase(suburb), state: m[2].toUpperCase(), postcode: m[3] };
}

function titleCase(s: string) {
  return s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

/** The area label used in analysis: stored suburb, else parsed from the address. */
export function areaOf(c: { suburb?: string | null; address?: string | null } | null | undefined): string | null {
  if (!c) return null;
  if (c.suburb?.trim()) return titleCase(c.suburb.trim());
  return parseAuAddress(c.address)?.suburb ?? null;
}
