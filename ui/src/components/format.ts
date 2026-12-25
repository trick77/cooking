// Small German formatters shared by every page (amounts, times, dates).

import type { Season } from "../api/types";

export function seasonLabel(season: Season): string {
  return {
    spring: "Frühling",
    summer: "Sommer",
    autumn: "Herbst",
    winter: "Winter",
  }[season];
}

// placeholderClass is the photo placeholder's class list: the same recipe gets
// the same colours everywhere (.card-ph.t0 to .t3 in index.css).
export function placeholderClass(recipeId: number): string {
  return `card-ph t${recipeId % 4}`;
}

// formatMinutes(90) -> "1 Std. 30 Min." (mock `dur`).
export function formatMinutes(total: number): string {
  if (total < 60) return `${total} Min.`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return `${hours} Std.${rest ? ` ${rest} Min.` : ""}`;
}

// formatAmount(1.5) -> "1.5", without trailing zeros; null renders as empty.
export function formatAmount(value: number | null): string {
  if (value === null) return "";
  return String(Math.round(value * 100) / 100);
}

const SHORT_DATE = new Intl.DateTimeFormat("de-CH", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function daysSince(isoDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (m === null) return null;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today.getTime() - day.getTime()) / 86_400_000);
}

// formatCookedDate("2026-12-01") -> "vor 3 Tagen", "gestern", "heute", or the
// short date for older entries ("5. Mai 2026") (mock `ago` + `dateAgo`).
export function formatCookedDate(isoDate: string): string {
  const d = daysSince(isoDate);
  if (d === null) return isoDate;
  if (d <= 0) return "heute";
  if (d === 1) return "gestern";
  if (d === 2) return "vorgestern";
  if (d < 14) return `vor ${d} Tagen`;
  if (d < 60) return `vor ${Math.round(d / 7)} Wochen`;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (m === null) return isoDate;
  return SHORT_DATE.format(
    new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])),
  );
}
