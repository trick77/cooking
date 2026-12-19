// The share text: one block per section, "- 500 g Mehl" lines, checked items
// stay out.

import type { Shopping } from "../../api/types";

import { shoppingText } from "./text";

const shopping: Shopping = {
  recipes: [{ id: 1, title: "Risotto", servings: 2 }],
  sections: [
    {
      name: "Backwaren",
      items: [
        {
          key: "i:mehl|g",
          name: "Mehl",
          amount: 500,
          unit: "g",
          checked: false,
        },
        {
          key: "i:hefe|g",
          name: "Hefe",
          amount: 20,
          unit: "g",
          checked: true,
        },
      ],
    },
    {
      name: "Obst & Gemüse",
      items: [
        {
          key: "i:zwiebeln|",
          name: "Zwiebeln",
          amount: 2,
          unit: "",
          checked: false,
        },
        {
          key: "c:7",
          name: "Haferflocken",
          amount: null,
          unit: "",
          checked: false,
          custom_id: 7,
        },
      ],
    },
    {
      name: "Milchprodukte",
      items: [
        {
          key: "i:milch|dl",
          name: "Milch",
          amount: 1,
          unit: "dl",
          checked: true,
        },
      ],
    },
  ],
};

test("one block per section with the unchecked items only", () => {
  expect(shoppingText(shopping)).toBe(
    [
      "Backwaren",
      "- 500 g Mehl",
      "",
      "Obst & Gemüse",
      "- 2 Zwiebeln",
      "- Haferflocken",
    ].join("\n"),
  );
});

test("a section that is all ticked off leaves no empty block", () => {
  expect(
    shoppingText({
      recipes: [],
      sections: [
        {
          name: "Milchprodukte",
          items: [
            {
              key: "i:milch|dl",
              name: "Milch",
              amount: 1,
              unit: "dl",
              checked: true,
            },
          ],
        },
      ],
    }),
  ).toBe("");
});

test("an amount without a unit renders bare", () => {
  expect(
    shoppingText({
      recipes: [],
      sections: [
        {
          name: "Obst & Gemüse",
          items: [
            {
              key: "i:limetten|",
              name: "Limetten",
              amount: 1.5,
              unit: "",
              checked: false,
            },
          ],
        },
      ],
    }),
  ).toBe("Obst & Gemüse\n- 1.5 Limetten");
});
