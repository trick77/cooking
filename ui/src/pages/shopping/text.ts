// shoppingText builds the plain-text version of the list for sharing: one
// block per section ("Obst & Gemüse" then "- 500 g Mehl" lines), checked items
// stay out. Pure, so tests can pin the exact text.

import type { Shopping, ShoppingItem } from "../../api/types";
import { formatAmount } from "../../components/format";

// itemLine is one "- " line without the dash: "500 g Mehl", "2 Zwiebeln" or
// just the name when the item carries no amount (own entries).
function itemLine(item: ShoppingItem): string {
  if (item.amount === null) return item.name;
  const amount = formatAmount(item.amount);
  return `${item.unit === "" ? amount : `${amount} ${item.unit}`} ${item.name}`;
}

export function shoppingText(shopping: Shopping): string {
  const blocks: string[] = [];
  for (const section of shopping.sections) {
    const lines = section.items
      .filter((item) => !item.checked)
      .map((item) => `- ${itemLine(item)}`);
    // A section that is all ticked off has nothing left to buy: skip it.
    if (lines.length === 0) continue;
    blocks.push([section.name, ...lines].join("\n"));
  }
  return blocks.join("\n\n");
}
