// The fetch wrapper's error mapping: server message, fallback, 401 and 409.

import { requestJSON, requestVoid } from "./http";
import { ApiError, AuthRequiredError, SaveConflictError } from "./http";
import { createRecipe } from "./recipes";
import type { RecipeInput } from "./types";

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(body === null ? null : JSON.stringify(body), { status }),
  );
}

function stubFetch(answer: () => Promise<Response>) {
  const fn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    answer(),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("a failed call throws ApiError with the server's message", async () => {
  stubFetch(() => respond({ error: "Datenbank kaputt" }, 500));
  const error = await requestJSON(
    "/api/v1/home",
    "Etwas ist schiefgelaufen",
  ).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).not.toBeInstanceOf(AuthRequiredError);
  expect((error as ApiError).status).toBe(500);
  expect((error as ApiError).message).toBe("Datenbank kaputt");
});

test("without an error body the German fallback is the message", async () => {
  stubFetch(() => respond(null, 500));
  const error = await requestVoid(
    "/api/v1/shopping",
    "Etwas ist schiefgelaufen",
  ).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).message).toBe("Etwas ist schiefgelaufen");
});

test("401 throws AuthRequiredError", async () => {
  stubFetch(() => respond({ error: "Bitte anmelden" }, 401));
  const error = await requestJSON(
    "/api/v1/shopping",
    "Etwas ist schiefgelaufen",
  ).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AuthRequiredError);
  expect((error as ApiError).status).toBe(401);
});

test("409 with similar titles throws SaveConflictError", async () => {
  stubFetch(() =>
    respond(
      {
        error: "Ähnliches Rezept vorhanden",
        similar: [{ id: 7, title: "Risotto" }],
      },
      409,
    ),
  );
  const error = await createRecipe({} as RecipeInput).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SaveConflictError);
  const conflict = error as SaveConflictError;
  expect(conflict.similar).toEqual([{ id: 7, title: "Risotto" }]);
  expect(conflict.duplicateOf).toBeUndefined();
});

test("409 with the same source URL carries duplicateOf", async () => {
  stubFetch(() =>
    respond(
      { error: "Schon vorhanden", duplicate_of: { id: 3, title: "Gulasch" } },
      409,
    ),
  );
  const error = await createRecipe({} as RecipeInput).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(SaveConflictError);
  expect((error as SaveConflictError).duplicateOf).toEqual({
    id: 3,
    title: "Gulasch",
  });
});

test("requests carry the JSON body and the method", async () => {
  const fn = stubFetch(() => respond({ id: 1 }, 201));
  const input = { title: "Suppe" } as unknown as RecipeInput;
  await createRecipe(input, { force: true });
  const call = fn.mock.calls[0];
  expect(String(call[0])).toBe("/api/v1/recipes?force=1");
  expect(call[1]?.method).toBe("POST");
  expect(JSON.parse(String(call[1]?.body))).toEqual(input);
});
