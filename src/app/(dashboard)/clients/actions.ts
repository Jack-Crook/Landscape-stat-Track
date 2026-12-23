"use server";

import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { clients } from "@/db/schema";
import { requireOrg } from "@/lib/auth";
import { safeReturnTo } from "@/lib/ids";
import { checkbox, formObject, invalid, optionalText, requiredText, type FormState } from "@/lib/actions";
import { AGE_BRACKETS, CLIENT_TYPES, LEAD_SOURCES } from "@/lib/constants";
import { parseAuAddress } from "@/lib/analytics/area";

const oneOf = (keys: readonly { key: string }[]) =>
  z.preprocess((v) => (v === "" ? undefined : v), z.enum(keys.map((k) => k.key) as [string, ...string[]]).optional());

const clientSchema = z.object({
  name: requiredText("Client name is required"),
  email: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().email("Enter a valid email").optional()),
  phone: optionalText,
  address: optionalText,
  notes: optionalText,
  isPreferred: checkbox,
  leadSource: oneOf(LEAD_SOURCES),
  referredBy: optionalText,
  clientType: oneOf(CLIENT_TYPES),
  ageBracket: oneOf(AGE_BRACKETS),
  suburb: optionalText,
  postcode: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().regex(/^\d{4}$/, "4-digit postcode").optional()),
});

export async function saveClient(_prev: FormState, formData: FormData): Promise<FormState> {
  const { orgId } = await requireOrg();
  const id = formData.get("id");
  const parsed = clientSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  // Fill the area from the address when it isn't typed, so area analysis works without extra effort.
  const parsedArea = parseAuAddress(d.address);
  const values = {
    name: d.name,
    email: d.email ?? null,
    phone: d.phone ?? null,
    address: d.address ?? null,
    notes: d.notes ?? null,
    isPreferred: d.isPreferred,
    leadSource: d.leadSource ?? null,
    referredBy: d.leadSource === "referral" || d.referredBy ? (d.referredBy ?? null) : null,
    clientType: d.clientType ?? null,
    ageBracket: d.ageBracket ?? null,
    suburb: d.suburb ?? parsedArea?.suburb ?? null,
    postcode: d.postcode ?? parsedArea?.postcode ?? null,
    updatedAt: new Date(),
  };

  let clientId: string;
  if (typeof id === "string" && id) {
    const [row] = await db
      .update(clients)
      .set(values)
      .where(and(eq(clients.id, id), eq(clients.orgId, orgId)))
      .returning({ id: clients.id });
    if (!row) return { ok: false, message: "Client not found" };
    clientId = row.id;
  } else {
    const [row] = await db.insert(clients).values({ ...values, orgId }).returning({ id: clients.id });
    clientId = row.id;
  }

  revalidatePath("/clients");
  // Back to the form they came from, with the new client already picked.
  const returnTo = safeReturnTo(formData.get("returnTo"));
  redirect(returnTo ? `${returnTo}${returnTo.includes("?") ? "&" : "?"}clientId=${clientId}` : `/clients/${clientId}`);
}

export async function deleteClient(formData: FormData) {
  const { orgId } = await requireOrg();
  const id = String(formData.get("id") ?? "");
  await db.delete(clients).where(and(eq(clients.id, id), eq(clients.orgId, orgId)));
  revalidatePath("/clients");
  redirect("/clients");
}
