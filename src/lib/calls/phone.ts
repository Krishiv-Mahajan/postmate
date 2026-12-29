/**
 * The number the person typed, and whether we are allowed to dial it.
 *
 * Two separate questions, deliberately kept apart:
 *  - the shape of the number (Indian mobile, normalised to E.164), and
 *  - the do-not-disturb registry.
 *
 * The shape check is local and always runs. The registry check needs a lookup
 * provider; when none is configured we say so plainly instead of pretending the
 * number is clear. TRAI scrubbing is our responsibility, not the carrier's.
 */
export interface NormalizedPhone {
  ok: boolean;
  e164?: string;
  error?: string;
}

/** Accepts +91XXXXXXXXXX, 91XXXXXXXXXX, 0XXXXXXXXXX or a bare 10-digit mobile. */
export function normalizeIndianMobile(input: string): NormalizedPhone {
  const raw = (input ?? "").trim();
  if (!raw) return { ok: false, error: "Enter a phone number." };
  const digits = raw.replace(/[^\d]/g, "");
  let local = "";
  if (raw.startsWith("+")) {
    if (!digits.startsWith("91")) return { ok: false, error: "Only Indian numbers (+91) are supported right now." };
    local = digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith("91")) {
    local = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    local = digits.slice(1);
  } else if (digits.length === 10) {
    local = digits;
  } else {
    return { ok: false, error: "That does not look like a 10-digit Indian mobile number." };
  }
  if (local.length !== 10) return { ok: false, error: "That does not look like a 10-digit Indian mobile number." };
  if (!/^[6-9]/.test(local)) return { ok: false, error: "Indian mobiles start with 6, 7, 8 or 9." };
  return { ok: true, e164: `+91${local}` };
}

export interface DndVerdict {
  status: "clear" | "blocked" | "unchecked";
  note: string;
}

/**
 * Ask the registry if the number is on do-not-disturb.
 *
 * Set DND_LOOKUP_URL to a service that answers {"dnd": true|false} for
 * ?number=<E.164>. With none configured the verdict is "unchecked", and the
 * caller decides: the API requires the person to have confirmed the number
 * before an unchecked dial is allowed.
 */
export async function checkDnd(
  e164: string,
  fetchImpl: typeof fetch = fetch
): Promise<DndVerdict> {
  const base = process.env.DND_LOOKUP_URL?.trim();
  if (!base) {
    return {
      status: "unchecked",
      note: "No DND lookup provider is configured, so the registry was not consulted. Dialling only because the number was confirmed by hand.",
    };
  }
  try {
    const url = `${base}${base.includes("?") ? "&" : "?"}number=${encodeURIComponent(e164)}`;
    const res = await fetchImpl(url, { headers: { accept: "application/json" } });
    if (!res.ok) return { status: "unchecked", note: `DND lookup returned ${res.status}; not consulted.` };
    const body = (await res.json()) as { dnd?: boolean; blocked?: boolean };
    const blocked = Boolean(body.dnd ?? body.blocked);
    return blocked
      ? { status: "blocked", note: "This number is on the do-not-disturb list, so the call was not placed." }
      : { status: "clear", note: "DND lookup says the number is clear." };
  } catch (err) {
    return { status: "unchecked", note: `DND lookup failed (${err instanceof Error ? err.message : "unknown error"}); not consulted.` };
  }
}
