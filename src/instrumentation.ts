/**
 * Every period in the app (months, BAS quarters, "today", overdue) is worked out in
 * server-local time, and Vercel's servers run in UTC. Without this, "this month" would
 * start at 10am on the 1st and mornings would still show yesterday.
 */
export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    process.env.TZ = process.env.APP_TIMEZONE || "Australia/Brisbane";
  }
}
