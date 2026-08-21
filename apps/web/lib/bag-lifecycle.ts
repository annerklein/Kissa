// Freeze / thaw calls for a bag.
//
// These live in one place because the rules are subtle and were previously
// expressed as PATCHes that the API had to reverse-engineer into an intent
// ("status: OPEN plus frozenGrams: 150" meaning "thaw everything except 150g").
// The API now takes the intent directly, and grams always mean "the amount to
// move", never "the amount to leave behind".

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== 'undefined'
    ? `http://${window.location.hostname}:3001`
    : 'http://localhost:3001');

async function post(path: string, body: Record<string, unknown>) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    // The API explains refusals in plain language ("Only 100g is frozen, so
    // 150g cannot be thawed"). Surface that rather than a generic failure.
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.message || `Request failed (${res.status})`);
  }

  return res.json();
}

/** Move everything in the tube into the freezer. */
export function freezeWholeBag(bagId: string) {
  return post(`/api/bags/${bagId}/freeze`, {});
}

/** Move `grams` from the tube into the freezer, leaving the rest in rotation. */
export function freezePortion(bagId: string, grams: number) {
  return post(`/api/bags/${bagId}/freeze`, { grams });
}

/** Bring the whole frozen pool back into the tube. */
export function thawWholeBag(bagId: string) {
  return post(`/api/bags/${bagId}/thaw`, {});
}

/** Bring `grams` back into the tube, leaving the remainder frozen. */
export function thawPortion(bagId: string, grams: number) {
  return post(`/api/bags/${bagId}/thaw`, { grams });
}
