// Collection page: name and recipes of one collection, the logged-in rename and
// delete actions, guests without actions and the unknown-id state. The API is
// stubbed on a URL predicate.

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import type { RecipeCard } from "../../api/types";
import { App } from "../../App";

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

interface Call {
  method: string;
  url: string;
  body: string | null;
}

type Routes = Record<string, unknown>;

// stubBackend answers /api/** from `routes`, keyed "METHOD /api/v1/path". A
// function value returns its own Response (errors, 204s); anything else is
// answered as JSON 200.
function stubBackend(routes: Routes): { calls: Call[] } {
  const calls: Call[] = [];
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input), window.location.origin);
      if (!url.pathname.startsWith("/api/")) return respond({});
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({
        method,
        url: url.pathname + url.search,
        body: typeof init?.body === "string" ? init.body : null,
      });
      const value = routes[`${method} ${url.pathname}`];
      if (typeof value === "function")
        return (value as () => Promise<Response>)();
      return respond(value ?? {});
    }),
  );
  return { calls };
}

function urls(calls: Call[]): string[] {
  return calls.map((call) => `${call.method} ${call.url}`);
}

function card(id: number, title: string): RecipeCard {
  return {
    id,
    title,
    total_min: 30,
    rating: null,
    last_cooked: null,
    cooked_count: 0,
    seasons: ["winter"],
    photo_id: null,
  };
}

const GUEST = { authenticated: false, import: false };
const LENA = { authenticated: true, name: "Lena", import: true };

const BASE_ROUTES: Routes = {
  "GET /api/v1/recipes": { recipes: [] },
  "GET /api/v1/tags": { tags: [] },
  "GET /api/v1/cuisines": { cuisines: [] },
  "GET /api/v1/collections": {
    collections: [{ id: 1, name: "Gäste", count: 1 }],
  },
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, "", "/sammlungen/1");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("shows the collection name, back link and its recipes", async () => {
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/me": GUEST,
    "GET /api/v1/recipes": { recipes: [card(3, "Kürbisgratin")] },
  });
  render(<App />);

  expect(
    await screen.findByRole("heading", { level: 1, name: "Gäste" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Kürbisgratin")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Zurück" })).toHaveAttribute(
    "href",
    "/rezepte",
  );
  await waitFor(() => {
    expect(urls(calls)).toContain("GET /api/v1/recipes?collection=1");
  });
});

test("an unknown collection gets its own empty state", async () => {
  window.history.pushState({}, "", "/sammlungen/99");
  stubBackend({ ...BASE_ROUTES, "GET /api/v1/me": GUEST });
  render(<App />);

  expect(
    await screen.findByText("Sammlung nicht gefunden"),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Zu den Rezepten" })).toHaveAttribute(
    "href",
    "/rezepte",
  );
});

test("logged-in users can rename the collection", async () => {
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/me": LENA,
    "GET /api/v1/recipes": { recipes: [card(3, "Kürbisgratin")] },
    "PUT /api/v1/collections/1": () =>
      respond({ id: 1, name: "Freunde", count: 1 }),
  });
  render(<App />);

  fireEvent.click(await screen.findByRole("button", { name: "Umbenennen" }));
  const input = screen.getByRole("textbox", {
    name: "Name",
  }) as HTMLInputElement;
  expect(input.value).toBe("Gäste");
  fireEvent.change(input, { target: { value: "Freunde" } });
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

  await waitFor(() => {
    expect(urls(calls)).toContain("PUT /api/v1/collections/1");
  });
  expect(calls.find((call) => call.method === "PUT")?.body).toBe(
    JSON.stringify({ name: "Freunde" }),
  );
  expect(
    await screen.findByRole("heading", { level: 1, name: "Freunde" }),
  ).toBeInTheDocument();
  expect(await screen.findByText("Sammlung umbenannt")).toBeInTheDocument();
});

test("logged-in users can delete the collection and land in the library", async () => {
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/me": LENA,
    "GET /api/v1/recipes": { recipes: [card(3, "Kürbisgratin")] },
    "DELETE /api/v1/collections/1": () =>
      Promise.resolve(new Response(null, { status: 204 })),
  });
  render(<App />);

  // The confirm sheet can be dismissed first …
  fireEvent.click(await screen.findByRole("button", { name: "Löschen" }));
  await screen.findByRole("dialog", { name: "Sammlung löschen" });
  fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  // … and then confirmed.
  fireEvent.click(screen.getByRole("button", { name: "Löschen" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Sammlung löschen",
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Löschen" }));
  await waitFor(() => {
    expect(urls(calls)).toContain("DELETE /api/v1/collections/1");
  });
  expect(await screen.findByText("Sammlung gelöscht")).toBeInTheDocument();
  expect(window.location.pathname).toBe("/rezepte");
});

test("guests see no actions and an empty collection explains how to fill it", async () => {
  stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/me": GUEST,
    "GET /api/v1/collections": {
      collections: [{ id: 1, name: "Gäste", count: 0 }],
    },
  });
  render(<App />);

  expect(
    await screen.findByText("Noch keine Rezepte in dieser Sammlung"),
  ).toBeInTheDocument();
  expect(screen.getByText(/tippe dort auf «In Sammlung»/)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Umbenennen" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Löschen" }),
  ).not.toBeInTheDocument();
});

test("a failed load offers a retry", async () => {
  let attempts = 0;
  stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/me": GUEST,
    "GET /api/v1/recipes": () => {
      attempts += 1;
      return attempts === 1
        ? respond({ error: "Kein Netz" }, 500)
        : respond({ recipes: [card(3, "Kürbisgratin")] });
    },
  });
  render(<App />);

  expect(await screen.findByText("Kein Netz")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Nochmal versuchen" }));
  expect(await screen.findByText("Kürbisgratin")).toBeInTheDocument();
  expect(attempts).toBe(2);
});
