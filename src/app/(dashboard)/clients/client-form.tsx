"use client";

import { useActionState } from "react";
import { Field, Section, Toggle } from "@/components/kit/ui";
import { FormMessage, SubmitButton } from "@/components/kit/client";
import type { FormState } from "@/lib/actions";
import { AGE_BRACKETS, CLIENT_TYPES, LEAD_SOURCES } from "@/lib/constants";
import { saveClient } from "./actions";

type ClientValues = {
  id?: string;
  name?: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  isPreferred?: boolean;
  leadSource?: string | null;
  referredBy?: string | null;
  clientType?: string | null;
  ageBracket?: string | null;
  suburb?: string | null;
  postcode?: string | null;
};

function Choice({ name, value, options, placeholder }: { name: string; value?: string | null; options: readonly { key: string; label: string }[]; placeholder: string }) {
  return (
    <select id={name} name={name} className="field" defaultValue={value ?? ""}>
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function ClientForm({ client, returnTo }: { client?: ClientValues; returnTo?: string }) {
  const [state, action] = useActionState<FormState, FormData>(saveClient, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-1" noValidate>
      {client?.id && <input type="hidden" name="id" value={client.id} />}
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      <FormMessage state={state} />
      <Section>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="name" error={e.name} className="sm:col-span-2">
            <input id="name" name="name" className="field" defaultValue={client?.name} autoComplete="name" required aria-invalid={!!e.name} />
          </Field>
          <Field label="Phone" htmlFor="phone" error={e.phone}>
            <input id="phone" name="phone" type="tel" className="field" defaultValue={client?.phone ?? ""} autoComplete="tel" />
          </Field>
          <Field label="Email" htmlFor="email" error={e.email}>
            <input id="email" name="email" type="email" className="field" defaultValue={client?.email ?? ""} autoComplete="email" aria-invalid={!!e.email} />
          </Field>
          <Field label="Address" htmlFor="address" error={e.address} className="sm:col-span-2">
            <input id="address" name="address" className="field" defaultValue={client?.address ?? ""} autoComplete="street-address" />
          </Field>
          <Field label="Notes" htmlFor="notes" className="sm:col-span-2" hint="Gate codes, dog in the yard, preferred days…">
            <textarea id="notes" name="notes" className="field" defaultValue={client?.notes ?? ""} />
          </Field>
          <div className="sm:col-span-2">
            <Toggle name="isPreferred" defaultChecked={client?.isPreferred} label="Preferred client" description="Shows a star in your client list." />
          </div>
        </div>
      </Section>
      <Section title="For your analysis" footer="All optional. These feed the win-chance, customer and lead source analysis. Ask before recording someone's age group.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="How did they hear about you?" htmlFor="leadSource" error={e.leadSource}>
            <Choice name="leadSource" value={client?.leadSource} options={LEAD_SOURCES} placeholder="Not recorded" />
          </Field>
          <Field label="Referred by" htmlFor="referredBy" hint="Client's name, if a referral">
            <input id="referredBy" name="referredBy" className="field" defaultValue={client?.referredBy ?? ""} />
          </Field>
          <Field label="Client type" htmlFor="clientType" error={e.clientType}>
            <Choice name="clientType" value={client?.clientType} options={CLIENT_TYPES} placeholder="Not recorded" />
          </Field>
          <Field label="Age group" htmlFor="ageBracket" error={e.ageBracket}>
            <Choice name="ageBracket" value={client?.ageBracket} options={AGE_BRACKETS} placeholder="Not recorded" />
          </Field>
          <Field label="Suburb" htmlFor="suburb" hint="Left blank, it's read from the address">
            <input id="suburb" name="suburb" className="field" defaultValue={client?.suburb ?? ""} />
          </Field>
          <Field label="Postcode" htmlFor="postcode" error={e.postcode}>
            <input id="postcode" name="postcode" className="field" inputMode="numeric" maxLength={4} defaultValue={client?.postcode ?? ""} aria-invalid={!!e.postcode} />
          </Field>
        </div>
      </Section>
      <div className="flex justify-end">
        <SubmitButton pendingText="Saving…">{client?.id ? "Save changes" : "Add client"}</SubmitButton>
      </div>
    </form>
  );
}
