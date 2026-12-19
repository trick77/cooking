// Home: the suggestion rows, the recently cooked list, the surprise draw and
// the empty/error states. The API is stubbed on a URL predicate.

import { fireEvent, render, screen } from "@testing-library/react";

import type { Home, RecipeCard } from "../../api/types";
import { App } from "../../App";

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

interface Call {
  method: string;
  url: string;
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
      calls.push({ method, url: url.pathname + url.search });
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

function card(id: number, title: string, extra: Partial<RecipeCard> = {}) {
  return {
    id,
    title,
    total_min: 30,
    rating: null,
    last_cooked: null,
    cooked_count: 0,
    seasons: ["winter"],
    photo_id: null,
    ...extra,
  } satisfies RecipeCard;
}

const ME = { authenticated: true, name: "Lena", import: true };

const HOME: Home = {
  season: "winter",
  rows: [
    {
      key: "winter",
      title: "Passt in den Winter",
      recipes: [card(1, "Kürbisgratin"), card(2, "Chili")],
    },
    {
      key: "quick",
      title: "Schnell, unter 30 Min.",
      recipes: [card(3, "Omelett")],
    },
  ],
  recent: [
    card(4, "Curry", { last_cooked: "2026-12-10", cooked_count: 2, rating: 4 }),
    card(5, "Pizza", { cooked_count: 3 }),
  ],
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, "", "/");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("renders the suggestion rows and the recently cooked list", async () => {
  const { calls } = stubBackend({
    "GET /api/v1/me": ME,
    "GET /api/v1/home": HOME,
  });
  render(<App />);

  expect(
    await screen.findByRole("heading", { name: "Was kochen wir heute?" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Passt in den Winter" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Schnell, unter 30 Min." }),
  ).toBeInTheDocument();
  expect(screen.getByText("Kürbisgratin")).toBeInTheDocument();
  expect(screen.getByText("Chili")).toBeInTheDocument();
  expect(screen.getByText("Omelett")).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "Zuletzt gekocht" }),
  ).toBeInTheDocument();
  expect(screen.getByText(/2× gekocht/)).toBeInTheDocument();
  expect(screen.getByText("3× gekocht")).toBeInTheDocument();
  expect(urls(calls)).toContain("GET /api/v1/home");
});

test("draws a surprise recipe and links to it", async () => {
  const drawn = [
    card(9, "Raclette", { total_min: 45, photo_id: 7 }),
    card(10, "Fondue", { total_min: 25, seasons: ["summer"] }),
  ];
  let draws = 0;
  const { calls } = stubBackend({
    "GET /api/v1/me": ME,
    "GET /api/v1/home": HOME,
    "GET /api/v1/home/surprise": () =>
      respond({ recipe: drawn[draws++] ?? null }),
  });
  render(<App />);

  fireEvent.click(
    await screen.findByRole("button", { name: "Überrasch mich" }),
  );
  expect(await screen.findByText("Wie wär’s mit …")).toBeInTheDocument();
  expect(screen.getByText("Raclette")).toBeInTheDocument();
  expect(screen.getByText("45 Min. · Passt zum Winter")).toBeInTheDocument();
  const link = screen.getByRole("link", { name: /Raclette/ });
  expect(link).toHaveAttribute("href", "/rezepte/9");
  expect(
    document.querySelector('img[src="/api/v1/photos/7/small"]'),
  ).not.toBeNull();

  // "Nochmal" draws again; the new recipe replaces the card.
  fireEvent.click(screen.getByRole("button", { name: "Nochmal" }));
  expect(await screen.findByText("Fondue")).toBeInTheDocument();
  expect(screen.getByText("25 Min. · Passt immer")).toBeInTheDocument();
  expect(
    urls(calls).filter((url) => url.endsWith("/home/surprise")),
  ).toHaveLength(2);
});

test("shows a friendly hint when the surprise is empty", async () => {
  stubBackend({
    "GET /api/v1/me": ME,
    "GET /api/v1/home": HOME,
    "GET /api/v1/home/surprise": { recipe: null },
  });
  render(<App />);

  fireEvent.click(
    await screen.findByRole("button", { name: "Überrasch mich" }),
  );
  expect(
    await screen.findByText(/leer ausgezogen – stöbere durch deine Rezepte/),
  ).toBeInTheDocument();
});

test("a failed surprise draw shows the server message", async () => {
  stubBackend({
    "GET /api/v1/me": ME,
    "GET /api/v1/home": HOME,
    "GET /api/v1/home/surprise": () =>
      respond({ error: "Der Topf ist leer" }, 500),
  });
  render(<App />);

  fireEvent.click(
    await screen.findByRole("button", { name: "Überrasch mich" }),
  );
  expect(await screen.findByText("Der Topf ist leer")).toBeInTheDocument();
});

test("an empty library invites the first recipe", async () => {
  stubBackend({
    "GET /api/v1/me": ME,
    "GET /api/v1/home": { season: "winter", rows: [], recent: [] },
  });
  render(<App />);

  expect(await screen.findByText("Noch keine Rezepte")).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Rezept hinzufügen" }),
  ).toHaveAttribute("href", "/neu");
});

test("a failed home load offers a retry", async () => {
  let attempts = 0;
  stubBackend({
    "GET /api/v1/me": ME,
    "GET /api/v1/home": () => {
      attempts += 1;
      return attempts === 1
        ? respond({ error: "Kein Netz" }, 500)
        : respond(HOME);
    },
  });
  render(<App />);

  expect(await screen.findByText("Kein Netz")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Nochmal versuchen" }));
  expect(
    await screen.findByRole("heading", { name: "Passt in den Winter" }),
  ).toBeInTheDocument();
  expect(attempts).toBe(2);
});

test("the hero search goes to the library with q", async () => {
  stubBackend({
    "GET /api/v1/home": { season: "winter", rows: [], recent: [] },
    "GET /api/v1/recipes": { recipes: [] },
    "GET /api/v1/me": { authenticated: false, import: false },
    "GET /api/v1/tags": { tags: [] },
    "GET /api/v1/cuisines": { cuisines: [] },
    "GET /api/v1/collections": { collections: [] },
  });
  render(<App />);
  const search = await screen.findByLabelText("Rezept, Zutat oder Tag suchen");
  fireEvent.change(search, { target: { value: "suppe" } });
  fireEvent.submit(search.closest("form") as HTMLFormElement);
  expect(window.location.pathname).toBe("/rezepte");
  expect(window.location.search).toBe("?q=suppe");
});

test("a surprise without a total time shows none", async () => {
  stubBackend({
    "GET /api/v1/home": { season: "winter", rows: [], recent: [] },
    "GET /api/v1/home/surprise": {
      recipe: {
        id: 3,
        title: "Salzwasser",
        total_min: 0,
        rating: null,
        last_cooked: null,
        cooked_count: 0,
        seasons: [],
        photo_id: null,
      },
    },
    "GET /api/v1/me": { authenticated: false, import: false },
    "GET /api/v1/collections": { collections: [] },
  });
  render(<App />);
  fireEvent.click(await screen.findByText("Überrasch mich"));
  const card = await screen.findByText("Salzwasser");
  expect(card.parentElement?.textContent).not.toContain("Min.");
  expect(card.parentElement?.textContent).toContain("Passt immer");
});
