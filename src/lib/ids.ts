/** Postgres throws on a malformed uuid, so check ids from URLs before querying with them. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

/** A same-site path to go back to, or null. "//evil.example" and "/\\evil.example" leave the site. */
export function safeReturnTo(value: unknown): string | null {
  return typeof value === "string" && /^\/(?![/\\])/.test(value) ? value : null;
}
