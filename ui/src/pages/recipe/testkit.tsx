// Test helpers shared by the recipe and cook page tests: the app providers
// around a page, a fetch stub that answers the API contract by URL, and the
// recipe fixture.

import { render } from "@testing-library/react";
import type { ReactElement } from "react";

import type {
  Collection,
  CookLogEntry,
  Ingredient,
  Me,
  Recipe,
  Step,
} from "../../api/types";
import { AuthProvider } from "../../app/auth";
import { CollectionsProvider } from "../../app/collections";
import { ToastProvider } from "../../app/toast";

export const ME_AUTH: Me = {
  authenticated: true,
  name: "Lena",
  import: true,
};
export const ME_GUEST: Me = { authenticated: false, import: false };

export interface ApiCall {
  method: string;
  path: string;
  body: unknown;
}

export interface ApiAnswer {
  status?: number;
  json?: unknown;
}

// renderPage puts a page into the providers the App wraps it in.
export function renderPage(ui: ReactElement) {
  return render(
    <ToastProvider>
      <AuthProvider>
        <CollectionsProvider>{ui}</CollectionsProvider>
      </AuthProvider>
    </ToastProvider>,
  );
}

// stubApi answers fetch for URLs under /api/ (the contract) and records every
// call; anything else is a 404.
export function stubApi(
  handler: (call: ApiCall) => ApiAnswer | undefined,
): ApiCall[] {
  const calls: ApiCall[] = [];
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input), window.location.origin);
      if (!url.pathname.startsWith("/api/")) {
        return Promise.resolve(new Response("", { status: 404 }));
      }
      const method = (init?.method ?? "GET").toUpperCase();
      let body: unknown;
      if (typeof init?.body === "string") body = JSON.parse(init.body);
      const call: ApiCall = { method, path: url.pathname, body };
      calls.push(call);
      const answer = handler(call) ?? { status: 404, json: {} };
      return Promise.resolve(
        new Response(JSON.stringify(answer.json ?? {}), {
          status: answer.status ?? 200,
        }),
      );
    },
  );
  return calls;
}

export interface Contract {
  calls: ApiCall[];
  state: {
    recipe: Recipe;
    collections: Collection[];
    shopping: { recipeId: number; servings: number } | null;
  };
}

// stubContract answers the recipe endpoints the two pages use, keeping a
// little server-side state so "re-fetch after every write" is observable.
export function stubContract({
  me = ME_AUTH,
  recipe,
  collections = [],
}: {
  me?: Me;
  recipe: Recipe;
  collections?: Collection[];
}): Contract {
  const state: Contract["state"] = {
    recipe,
    collections,
    shopping: null,
  };
  const calls = stubApi((call) => {
    const { method, path, body } = call;
    const base = `/api/v1/recipes/${recipe.id}`;
    if (method === "GET" && path === "/api/v1/me") return { json: me };
    if (method === "GET" && path === base) return { json: state.recipe };
    if (method === "PUT" && path === `${base}/rating`) {
      const rating = (body as { rating: number | null }).rating;
      state.recipe = { ...state.recipe, rating };
      return { json: {} };
    }
    if (method === "POST" && path === `${base}/cooked`) {
      const note = (body as { note: string }).note;
      const entry: CookLogEntry = {
        id: 900 + (state.recipe.cook_log?.length ?? 0),
        cooked_on: "2026-12-19",
        note,
      };
      state.recipe = {
        ...state.recipe,
        cook_log: [...(state.recipe.cook_log ?? []), entry],
        cooked_count: state.recipe.cooked_count + 1,
      };
      return { json: entry };
    }
    const cooked = new RegExp(`^${base}/cooked/(\\d+)$`).exec(path);
    if (method === "DELETE" && cooked !== null) {
      const cookedId = Number(cooked[1]);
      state.recipe = {
        ...state.recipe,
        cook_log: (state.recipe.cook_log ?? []).filter(
          (entry) => entry.id !== cookedId,
        ),
        cooked_count: Math.max(0, state.recipe.cooked_count - 1),
      };
      return { json: {} };
    }
    if (method === "GET" && path === "/api/v1/collections") {
      return { json: { collections: state.collections } };
    }
    const member = new RegExp(
      `^/api/v1/collections/(\\d+)/recipes/${recipe.id}$`,
    ).exec(path);
    if (member !== null && (method === "PUT" || method === "DELETE")) {
      const collectionId = Number(member[1]);
      const known = state.collections.find(
        (entry) => entry.id === collectionId,
      );
      const others = state.recipe.collections.filter(
        (entry) => entry.id !== collectionId,
      );
      state.recipe = {
        ...state.recipe,
        collections:
          method === "PUT"
            ? [
                ...others,
                {
                  id: collectionId,
                  name: known?.name ?? `Sammlung ${collectionId}`,
                },
              ]
            : others,
      };
      return { json: {} };
    }
    if (method === "PUT" && path === `/api/v1/shopping/recipes/${recipe.id}`) {
      state.shopping = {
        recipeId: recipe.id,
        servings: (body as { servings: number }).servings,
      };
      return { json: { recipes: [], sections: [] } };
    }
    return undefined;
  });
  return { calls, state };
}

// makeRecipe is the recipe fixture; every field can be overridden.
export function makeRecipe(overrides: Partial<Recipe> = {}): Recipe {
  return {
    id: 1,
    title: "Zürcher Geschnetzeltes",
    description: "",
    source_url: "https://example.com/geschnetzeltes",
    translated: true,
    cuisine: "Schweizerisch",
    servings: 4,
    prep_min: 20,
    cook_min: 25,
    total_min: 45,
    seasons: ["winter"],
    tags: ["Klassiker"],
    rating: 4,
    last_cooked: "2026-11-30",
    cooked_count: 3,
    photos: [{ id: 7 }],
    ingredients: makeIngredients(),
    steps: makeSteps(),
    collections: [],
    ...overrides,
  };
}

export function makeIngredients(): Ingredient[] {
  return [
    {
      amount: 400,
      unit: "g",
      name: "Kalbfleisch",
      note: "geschnetzelt",
      section: "",
    },
    { amount: 2, unit: "", name: "Zwiebeln", note: "", section: "" },
    { amount: null, unit: "", name: "Salz", note: "", section: "" },
  ];
}

export function makeSteps(): Step[] {
  return [
    {
      text: "Die Zwiebeln hacken und das Kalbfleisch anbraten.",
      timer_min: null,
    },
    { text: "Mit Rahm ablöschen und köcheln lassen.", timer_min: 5 },
    { text: "Mit Salz abschmecken.", timer_min: null },
  ];
}
