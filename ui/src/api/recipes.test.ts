// Recipe endpoints: the /recipes query string (empty params omitted).

import { getRecipes, logCooked } from "./recipes";

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function stubFetch() {
  const fn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    respond({ recipes: [], id: 1, cooked_on: "2026-12-19", note: "" }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("getRecipes builds the query string and omits empty params", async () => {
  const fn = stubFetch();
  await getRecipes({
    q: "Suppe",
    max_minutes: 30,
    cuisine: "",
    tag: undefined,
    season: "winter",
    min_rating: 4,
    collection: 2,
    sort: "title",
  });
  expect(fn.mock.calls[0][0]).toBe(
    "/api/v1/recipes?q=Suppe&max_minutes=30&season=winter&min_rating=4&collection=2&sort=title",
  );
});

test("getRecipes without params has no query string", async () => {
  const fn = stubFetch();
  await getRecipes();
  await getRecipes({});
  expect(fn.mock.calls[0][0]).toBe("/api/v1/recipes");
  expect(fn.mock.calls[1][0]).toBe("/api/v1/recipes");
});

test("the answer's recipes array is returned", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      respond({
        recipes: [
          {
            id: 1,
            title: "Risotto",
            total_min: 40,
            rating: null,
            last_cooked: null,
            cooked_count: 0,
            seasons: ["winter"],
            photo_id: null,
          },
        ],
      }),
    ),
  );
  const recipes = await getRecipes({ q: "Risotto" });
  expect(recipes).toHaveLength(1);
  expect(recipes[0].title).toBe("Risotto");
});

test("logCooked posts the entry and returns it", async () => {
  const fn = stubFetch();
  await logCooked(5, { cooked_on: "2026-12-19", note: "War gut" });
  const call = fn.mock.calls[0];
  expect(String(call[0])).toBe("/api/v1/recipes/5/cooked");
  expect(call[1]?.method).toBe("POST");
  expect(JSON.parse(String(call[1]?.body))).toEqual({
    cooked_on: "2026-12-19",
    note: "War gut",
  });
});
