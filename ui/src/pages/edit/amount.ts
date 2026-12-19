// parseAmount turns the free-text amount field into the number the API
// expects: "1.5", "1,5", "1/2", the mixed "1 1/2" and the typographic "½" all
// parse. Pure on purpose so it can be tested directly.

// UNICODE_FRACTIONS are the fractions a phone keyboard offers as one character.
const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 1 / 2,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 1 / 4,
  "¾": 3 / 4,
};

// AMOUNT_PROBLEM is the message an unparsable amount field shows; «ca.» and
// ranges are prose for the note, not a number.
export const AMOUNT_PROBLEM =
  "Bitte eine Zahl, z. B. 1.5 oder 1/2 – «ca.» und Bereiche gehören in die Notiz.";

// fractionOf reads one fraction ("1/2", "½"), null when it is none or by zero.
function fractionOf(part: string): number | null {
  const unicode = UNICODE_FRACTIONS[part];
  if (unicode !== undefined) return unicode;
  const m = /^(\d+)\/(\d+)$/.exec(part);
  if (m === null) return null;
  const denominator = Number(m[2]);
  return denominator === 0 ? null : Number(m[1]) / denominator;
}

// parseAmount reads the field: a decimal (dot or comma), a fraction, or a whole
// plus one of them. Empty is "no amount" (null); text that is no number is null
// too — amountProblem tells the two apart, and the form refuses to save on one.
export function parseAmount(text: string): number | null {
  const value = text.trim().replace(",", ".");
  if (value === "") return null;
  let total = 0;
  for (const part of value.split(/\s+/)) {
    if (/^\d*\.?\d+$/.test(part)) {
      total += Number(part);
      continue;
    }
    const fraction = fractionOf(part);
    if (fraction === null) return null;
    total += fraction;
  }
  return total;
}

// amountProblem is the field's inline message: null for an empty or parsable
// field, AMOUNT_PROBLEM for text that is neither a number nor empty.
export function amountProblem(text: string): string | null {
  if (text.trim() === "") return null;
  return parseAmount(text) === null ? AMOUNT_PROBLEM : null;
}
