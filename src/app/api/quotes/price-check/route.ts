import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { SITE_ACCESS_KEYS, WORK_UNIT_KEYS } from "@/lib/constants";
import { checkPrice } from "@/lib/data/price-check";

const amount = z.number().positive().max(100_000_000).nullable();
const body = z.object({
  quoteId: z.uuid().nullable(),
  clientId: z.uuid().nullable(),
  category: z.string().max(200).nullable(),
  size: amount,
  unit: z.enum(WORK_UNIT_KEYS).nullable(),
  height: amount,
  material: z.string().max(500).nullable(),
  access: z.enum(SITE_ACCESS_KEYS).nullable(),
  price: amount,
  cost: amount,
});

/** POST the work on a quote → what past quotes say about its price and chance. Reads only. */
export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return Response.json({ error: "Sign in again." }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Check the details of the work." }, { status: 400 });
  return Response.json(await checkPrice(current.orgId, parsed.data));
}
