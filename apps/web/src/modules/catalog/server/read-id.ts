/** A positive 32-bit integer of a form (a database id, an amount in cents); anything else is not one of ours. */
export function readId(formData: FormData, name: string): number | null {
  const value = formData.get(name);
  const id = typeof value === "string" && /^\d{1,10}$/.test(value) ? Number(value) : 0;
  return id > 0 && id <= 2_147_483_647 ? id : null;
}
