// Library: debounced search, the filter and sort sheets, the URL query as the
// filter state and the collections strip. The API is stubbed on a URL predicate.

import { fireEvent, render, screen, waitFor } from "@testing-library/react";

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

const BASE_ROUTES: Routes = {
  "GET /api/v1/me": { authenticated: false, import: false },
  "GET /api/v1/recipes": { recipes: [] },
  "GET /api/v1/tags": { tags: ["Ofen", "Vegetarisch"] },
  "GET /api/v1/cuisines": { cuisines: ["Italienisch", "Schweizer"] },
  "GET /api/v1/collections": { collections: [] },
};

function searchField(): HTMLInputElement {
  return screen.getByRole("textbox", {
    name: "Suche",
  }) as HTMLInputElement;
}

function chip(name: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${name}`) });
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, "", "/rezepte");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("typing searches with q after a short pause, and the clear button resets it", async () => {
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/recipes": { recipes: [card(1, "Suppe")] },
  });
  // Search-text changes replace the history entry: typing through a pause must
  // not leave an entry per pause behind.
  const pushed = vi.spyOn(window.history, "pushState");
  const replaced = vi.spyOn(window.history, "replaceState");
  render(<App />);

  fireEvent.change(searchField(), { target: { value: "suppe" } });
  await waitFor(() => {
    expect(urls(calls)).toContain("GET /api/v1/recipes?q=suppe");
  });
  expect(window.location.search).toBe("?q=suppe");
  expect(pushed).not.toHaveBeenCalled();
  expect(replaced).toHaveBeenCalled();
  pushed.mockRestore();
  replaced.mockRestore();
  expect(await screen.findByText("Suppe")).toBeInTheDocument();
  expect(screen.getByText("1 Rezept")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Suche leeren" }));
  expect(window.location.search).toBe("");
  await waitFor(() => {
    expect(urls(calls)).toContain("GET /api/v1/recipes?q=suppe");
    expect(
      urls(calls).filter((url) => url === "GET /api/v1/recipes"),
    ).not.toHaveLength(0);
  });
  expect(searchField().value).toBe("");
});

test("each filter chip sets its query parameter", async () => {
  stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/recipes": {
      recipes: [card(1, "Kürbisgratin"), card(2, "Suppe")],
    },
  });
  render(<App />);
  await screen.findByText("Kürbisgratin");

  fireEvent.click(chip("Dauer"));
  fireEvent.click(await screen.findByRole("button", { name: "bis 30 Min." }));
  expect(window.location.search).toBe("?max_minutes=30");
  expect(chip("Dauer")).toHaveTextContent("Dauer: bis 30 Min.");

  fireEvent.click(chip("Küche"));
  fireEvent.click(await screen.findByRole("button", { name: "Italienisch" }));
  expect(window.location.search).toBe("?max_minutes=30&cuisine=Italienisch");

  fireEvent.click(chip("Tag"));
  fireEvent.click(await screen.findByRole("button", { name: "Ofen" }));
  expect(window.location.search).toBe(
    "?max_minutes=30&cuisine=Italienisch&tag=Ofen",
  );

  fireEvent.click(chip("Saison"));
  fireEvent.click(await screen.findByRole("button", { name: "Winter" }));
  expect(window.location.search).toBe(
    "?max_minutes=30&cuisine=Italienisch&tag=Ofen&season=winter",
  );

  fireEvent.click(chip("Bewertung"));
  fireEvent.click(await screen.findByRole("button", { name: "ab 4 Sternen" }));
  expect(window.location.search).toBe(
    "?max_minutes=30&cuisine=Italienisch&tag=Ofen&season=winter&min_rating=4",
  );
  expect(chip("Bewertung")).toHaveTextContent("Bewertung: ab 4 Sternen");
});

test("combined filters reach the API and a sheet can clear one filter", async () => {
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/recipes": { recipes: [card(1, "Suppe")] },
  });
  render(<App />);
  await screen.findByText("Suppe");

  fireEvent.click(chip("Dauer"));
  fireEvent.click(await screen.findByRole("button", { name: "bis 30 Min." }));
  fireEvent.click(chip("Bewertung"));
  fireEvent.click(await screen.findByRole("button", { name: "ab 4 Sternen" }));
  await waitFor(() => {
    expect(urls(calls)).toContain(
      "GET /api/v1/recipes?max_minutes=30&min_rating=4",
    );
  });

  // The sheet's "Zurücksetzen" drops its own filter, the chip shows that.
  fireEvent.click(chip("Dauer"));
  fireEvent.click(await screen.findByRole("button", { name: "Zurücksetzen" }));
  expect(window.location.search).toBe("?min_rating=4");
  expect(chip("Dauer")).toHaveTextContent("Dauer");
  expect(chip("Dauer").className).not.toContain("on");
});

test("Filter zurücksetzen clears every filter but keeps the search", async () => {
  stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/recipes": { recipes: [card(1, "Suppe")] },
  });
  render(<App />);
  await screen.findByText("Suppe");

  fireEvent.change(searchField(), { target: { value: "suppe" } });
  await waitFor(() => {
    expect(window.location.search).toBe("?q=suppe");
  });
  fireEvent.click(chip("Dauer"));
  fireEvent.click(await screen.findByRole("button", { name: "bis 30 Min." }));
  expect(window.location.search).toBe("?q=suppe&max_minutes=30");

  fireEvent.click(screen.getByRole("button", { name: "Filter zurücksetzen" }));
  expect(window.location.search).toBe("?q=suppe");
  expect(searchField().value).toBe("suppe");
});

test("the sort sheet reorders and writes sort to the URL", async () => {
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/recipes": { recipes: [card(1, "Suppe"), card(2, "Salat")] },
  });
  render(<App />);
  await screen.findByText("Suppe");

  fireEvent.click(screen.getByRole("button", { name: "Neueste" }));
  fireEvent.click(await screen.findByRole("button", { name: "A–Z" }));
  expect(window.location.search).toBe("?sort=title");
  expect(
    await screen.findByRole("button", { name: "A–Z" }),
  ).toBeInTheDocument();
  await waitFor(() => {
    expect(urls(calls)).toContain("GET /api/v1/recipes?sort=title");
  });

  // "Neueste" is the default and drops the parameter again.
  fireEvent.click(screen.getByRole("button", { name: "A–Z" }));
  fireEvent.click(await screen.findByRole("button", { name: "Neueste" }));
  expect(window.location.search).toBe("");
});

test("restores the filter state from the URL on mount", async () => {
  window.history.pushState(
    {},
    "",
    "/rezepte?q=salat&max_minutes=30&cuisine=Italienisch&sort=title",
  );
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/recipes": { recipes: [card(2, "Salat")] },
  });
  render(<App />);

  expect(await screen.findByText("Salat")).toBeInTheDocument();
  expect(searchField().value).toBe("salat");
  expect(chip("Dauer")).toHaveTextContent("Dauer: bis 30 Min.");
  expect(chip("Küche")).toHaveTextContent("Küche: Italienisch");
  expect(screen.getByRole("button", { name: "A–Z" })).toBeInTheDocument();
  expect(urls(calls)).toContain(
    "GET /api/v1/recipes?q=salat&max_minutes=30&cuisine=Italienisch&sort=title",
  );
});

test("the collections strip links to collections; guests cannot create one", async () => {
  stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/collections": {
      collections: [
        { id: 1, name: "Gäste", count: 2 },
        { id: 2, name: "Brunch", count: 1 },
      ],
    },
  });
  render(<App />);

  expect(await screen.findByText("Sammlungen")).toBeInTheDocument();
  const link = screen.getByRole("link", { name: /Gäste/ });
  expect(link).toHaveAttribute("href", "/sammlungen/1");
  expect(screen.getByText("2 Rezepte")).toBeInTheDocument();
  expect(screen.getByText("1 Rezept")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Neue Sammlung" }),
  ).not.toBeInTheDocument();
});

test("logged-in users can create a collection from the strip", async () => {
  let created = false;
  const { calls } = stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/me": { authenticated: true, name: "Lena", import: true },
    "GET /api/v1/collections": () =>
      respond({
        collections: created
          ? [{ id: 7, name: "Sonntagsküche", count: 0 }]
          : [],
      }),
    "POST /api/v1/collections": () => {
      created = true;
      return respond({ id: 7, name: "Sonntagsküche", count: 0 });
    },
  });
  render(<App />);

  fireEvent.click(await screen.findByRole("button", { name: "Neue Sammlung" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
    target: { value: "Sonntagsküche" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));

  await waitFor(() => {
    expect(urls(calls)).toContain("POST /api/v1/collections");
  });
  expect(calls.find((call) => call.method === "POST")?.body).toBe(
    JSON.stringify({ name: "Sonntagsküche" }),
  );
  expect(await screen.findByText("Sammlung angelegt")).toBeInTheDocument();
  expect(await screen.findByText("Sonntagsküche")).toBeInTheDocument();
});

test("an empty result explains what did not match", async () => {
  stubBackend(BASE_ROUTES);
  render(<App />);

  expect(
    await screen.findByText("Kein Rezept passt zu diesen Filtern."),
  ).toBeInTheDocument();
  expect(screen.getByText("Hier köchelt gerade nichts")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Filter zurücksetzen" }),
  ).not.toBeInTheDocument();

  fireEvent.change(searchField(), { target: { value: "Raclette" } });
  expect(
    await screen.findByText("Kein Rezept passt zu «Raclette»."),
  ).toBeInTheDocument();
});

test("a failed list load offers a retry", async () => {
  let attempts = 0;
  stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/recipes": () => {
      attempts += 1;
      return attempts === 1
        ? respond({ error: "Kein Netz" }, 500)
        : respond({ recipes: [card(1, "Suppe")] });
    },
  });
  render(<App />);

  expect(await screen.findByText("Kein Netz")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Nochmal versuchen" }));
  expect(await screen.findByText("Suppe")).toBeInTheDocument();
  expect(attempts).toBe(2);
});

test("a failed vocabulary load is retried from the sheet", async () => {
  let attempts = 0;
  stubBackend({
    ...BASE_ROUTES,
    "GET /api/v1/cuisines": () => {
      attempts += 1;
      return attempts === 1
        ? respond({ error: "Kein Netz" }, 500)
        : respond({ cuisines: ["Italienisch"] });
    },
  });
  render(<App />);
  await screen.findByText("Hier köchelt gerade nichts");

  fireEvent.click(chip("Küche"));
  expect(
    await screen.findByText("Die Auswahl konnte nicht geladen werden"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Nochmal versuchen" }));

  fireEvent.click(chip("Küche"));
  expect(
    await screen.findByRole("button", { name: "Italienisch" }),
  ).toBeInTheDocument();
  expect(attempts).toBe(2);
});
