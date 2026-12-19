// parseAmount turns the free-text amount field into the number the API
// expects: "1.5", "1,5" and "1/2" all parse, anything unparsable is "no
// amount" (null). Pure on purpose so it can be tested directly.

export function parseAmount(text: string): number | null {
  const value = text.trim().replace(",", ".");
  if (value === "") return null;
  const mixed = /^(\d+) (\d+)\/(\d+)$/.exec(value);
  if (mixed) {
    const denominator = Number(mixed[3]);
    return denominator === 0
      ? null
      : Number(mixed[1]) + Number(mixed[2]) / denominator;
  }
  const fraction = /^(\d+)\/(\d+)$/.exec(value);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator === 0 ? null : Number(fraction[1]) / denominator;
  }
  if (value === "." || !/^\d*\.?\d*$/.test(value)) return null;
  return Number(value);
}
