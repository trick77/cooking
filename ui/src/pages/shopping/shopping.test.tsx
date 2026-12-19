// The shopping list page against a stubbed API: sections and amounts, ticking
// off with its optimistic move and rollback, servings, own entries, sharing,
// clearing, the empty state and the login wall.

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import type { Me, Shopping } from "../../api/types";
import { AuthProvider } from "../../app/auth";
import { CollectionsProvider } from "../../app/collections";
import { Shell } from "../../app/Shell";
import { ThemeProvider } from "../../app/theme";
import { ToastProvider } from "../../app/toast";
import { ShoppingPage } from "./index";
import { shoppingText } from "./text";

interface Recorded {
  method: string;
  path: string;
  body: unknown;
}

interface Failure {
  status: number;
  error: string;
}

interface Backend {
  requests: Recorded[];
  me: Me;
  shopping: Shopping;
  /** Return a failure for a request to make the server answer an error. */
  fail: (request: Recorded) => Failure | null;
  /** Hold a request's answer back (the body is built now), to answer out of order. */
  hold: (request: Recorded) => Promise<void> | null;
}

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

function clone(shopping: Shopping): Shopping {
  return JSON.parse(JSON.stringify(shopping)) as Shopping;
}

function fixture(): Shopping {
  return {
    recipes: [
      { id: 1, title: "Risotto", servings: 2 },
      { id: 2, title: "Salat", servings: 1 },
    ],
    sections: [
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
            key: "i:limetten|",
            name: "Limetten",
            amount: 1.5,
            unit: "",
            checked: true,
          },
          {
            key: "i:knoblauch|",
            name: "Knoblauch",
            amount: null,
            unit: "",
            checked: false,
          },
        ],
      },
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
        ],
      },
      {
        name: "Eigene Einträge",
        items: [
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
    ],
  };
}

const LOGGED_IN: Me = { authenticated: true, name: "Lena", import: true };
const GUEST: Me = { authenticated: false, import: false };

// stubBackend answers the API on a URL predicate and applies the mutations to
// the list, so the page sees plausible new states.
function stubBackend(initial: Shopping, me: Me = LOGGED_IN): Backend {
  const backend: Backend = {
    requests: [],
    me,
    shopping: clone(initial),
    fail: () => null,
    hold: () => null,
  };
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
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      if (!url.pathname.startsWith("/api/")) {
        return Promise.reject(new Error(`unexpected request ${url.pathname}`));
      }
      const method = (init?.method ?? "GET").toUpperCase();
      const body =
        init?.body === undefined
          ? undefined
          : (JSON.parse(String(init.body)) as unknown);
      const request: Recorded = { method, path: url.pathname, body };
      backend.requests.push(request);
      // The answer is built now (the body as of this request) and delivered
      // when the test releases it: two ticks can then be answered backwards.
      const answer = ((): Promise<Response> => {
        const failure = backend.fail(request);
        if (failure !== null) {
          return respond({ error: failure.error }, failure.status);
        }
        if (url.pathname === "/api/v1/me") return respond(backend.me);
        if (url.pathname === "/api/v1/collections") return respond([]);
        const { shopping } = backend;
        if (url.pathname === "/api/v1/shopping") {
          if (method === "GET") return respond(shopping);
          if (method === "DELETE") {
            backend.shopping = { recipes: [], sections: [] };
            return respond(backend.shopping);
          }
        }
        const recipe = /^\/api\/v1\/shopping\/recipes\/(\d+)$/.exec(
          url.pathname,
        );
        if (recipe !== null) {
          const id = Number(recipe[1]);
          if (method === "PUT") {
            const servings = (body as { servings: number }).servings;
            for (const entry of shopping.recipes) {
              if (entry.id === id) entry.servings = servings;
            }
          }
          if (method === "DELETE") {
            shopping.recipes = shopping.recipes.filter((r) => r.id !== id);
          }
          return respond(shopping);
        }
        if (url.pathname === "/api/v1/shopping/items" && method === "POST") {
          const name = (body as { name: string }).name;
          let section = shopping.sections.find(
            (s) => s.name === "Eigene Einträge",
          );
          if (section === undefined) {
            section = { name: "Eigene Einträge", items: [] };
            shopping.sections.push(section);
          }
          section.items.push({
            key: `c:${section.items.length + 100}`,
            name,
            amount: null,
            unit: "",
            checked: false,
            custom_id: section.items.length + 100,
          });
          return respond(shopping);
        }
        const item = /^\/api\/v1\/shopping\/items\/(\d+)$/.exec(url.pathname);
        if (item !== null && method === "DELETE") {
          const id = Number(item[1]);
          for (const section of shopping.sections) {
            section.items = section.items.filter((i) => i.custom_id !== id);
          }
          return respond(shopping);
        }
        if (url.pathname === "/api/v1/shopping/checked" && method === "PUT") {
          const { key, checked } = body as { key: string; checked: boolean };
          for (const section of shopping.sections) {
            for (const entry of section.items) {
              if (entry.key === key) entry.checked = checked;
            }
          }
          return respond(shopping);
        }
        return Promise.reject(new Error(`unexpected request ${url.pathname}`));
      })();
      const wait = backend.hold(request);
      return wait === null ? answer : wait.then(() => answer);
    }),
  );
  return backend;
}

function renderPage() {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CollectionsProvider>
            <Shell>
              <ShoppingPage />
            </Shell>
          </CollectionsProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
}

function itemNames(section: HTMLElement): (string | null | undefined)[] {
  return Array.from(section.querySelectorAll(".txt")).map(
    (txt) => txt.textContent,
  );
}

function last(backend: Backend): Recorded {
  return backend.requests[backend.requests.length - 1];
}

function sectionOf(name: string | RegExp): HTMLElement {
  const heading = screen.getByRole("heading", { level: 3, name });
  return heading.closest("section") as HTMLElement;
}

function resetNavigator(): void {
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "clipboard");
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, "", "/einkauf");
});

afterEach(() => {
  resetNavigator();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.remove());
});

test("guests see the locked screen and no shopping request goes out", async () => {
  const backend = stubBackend(fixture(), GUEST);
  renderPage();

  expect(
    await screen.findByRole("heading", { level: 1, name: "Einkaufsliste" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Die Einkaufsliste gibt es nur mit Login/),
  ).toBeInTheDocument();
  expect(
    backend.requests.filter((r) => r.path.includes("/shopping")),
  ).toHaveLength(0);
});

test("renders the recipes, sections, amounts and the progress", async () => {
  stubBackend(fixture());
  renderPage();

  expect(
    await screen.findByRole("heading", { level: 1, name: "Einkauf" }),
  ).toBeInTheDocument();
  expect(await screen.findByText("1 von 5 erledigt")).toBeInTheDocument();
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  for (const name of [/Obst & Gemüse/, /Backwaren/, /Eigene Einträge/]) {
    expect(screen.getByRole("heading", { level: 3, name })).toBeInTheDocument();
  }
  // The merged amount, its unit and the name.
  expect(screen.getByText("500 g")).toBeInTheDocument();
  expect(screen.getByText("Mehl")).toBeInTheDocument();
  // Checked items are struck through and sorted to the end of their section.
  const section = sectionOf(/Obst & Gemüse/);
  expect(itemNames(section)).toEqual(["Zwiebeln", "Knoblauch", "Limetten"]);
  expect(section.querySelectorAll("li.on")).toHaveLength(1);
  // The recipe links to its page and carries its servings.
  const link = screen.getByRole("link", { name: /Risotto/ });
  expect(link).toHaveAttribute("href", "/rezepte/1");
  expect(within(link).getByText("2 Portionen")).toBeInTheDocument();
});

test("ticking an item sends the PUT and moves the row to the end", async () => {
  const backend = stubBackend(fixture());
  renderPage();

  fireEvent.click(await screen.findByRole("checkbox", { name: /Zwiebeln/ }));
  expect(last(backend)).toEqual({
    method: "PUT",
    path: "/api/v1/shopping/checked",
    body: { key: "i:zwiebeln|", checked: true },
  });

  await screen.findByText("2 von 5 erledigt");
  const section = sectionOf(/Obst & Gemüse/);
  // The ticked row is now behind the unticked ones of its section.
  await waitFor(() =>
    expect(itemNames(section)).toEqual(["Knoblauch", "Zwiebeln", "Limetten"]),
  );
  expect(section.querySelectorAll("li.on")).toHaveLength(2);
});

test("a failed tick rolls the row back and shows the server message", async () => {
  const backend = stubBackend(fixture());
  backend.fail = (request) =>
    request.path === "/api/v1/shopping/checked"
      ? { status: 500, error: "Speichern fehlgeschlagen" }
      : null;
  renderPage();

  fireEvent.click(await screen.findByRole("checkbox", { name: /Zwiebeln/ }));
  expect(
    await screen.findByText("Speichern fehlgeschlagen"),
  ).toBeInTheDocument();

  const section = sectionOf(/Obst & Gemüse/);
  await waitFor(() =>
    expect(itemNames(section)).toEqual(["Zwiebeln", "Knoblauch", "Limetten"]),
  );
  expect(screen.getByRole("checkbox", { name: /Zwiebeln/ })).not.toBeChecked();
  expect(screen.getByText("1 von 5 erledigt")).toBeInTheDocument();
});

test("the servings stepper sends PUT and the minimum is one", async () => {
  const backend = stubBackend(fixture());
  renderPage();

  const risotto = (await screen.findByText("Risotto")).closest(
    ".srec",
  ) as HTMLElement;
  fireEvent.click(
    within(risotto).getByRole("button", { name: "Portionen erhöhen" }),
  );
  expect(last(backend)).toEqual({
    method: "PUT",
    path: "/api/v1/shopping/recipes/1",
    body: { servings: 3 },
  });
  await waitFor(() =>
    expect(within(risotto).getByText("3 Portionen")).toBeInTheDocument(),
  );

  fireEvent.click(
    within(risotto).getByRole("button", { name: "Portionen verringern" }),
  );
  expect(last(backend)).toEqual({
    method: "PUT",
    path: "/api/v1/shopping/recipes/1",
    body: { servings: 2 },
  });
  // One portion is the floor: the minus of the single-portion recipe is off.
  const salat = (await screen.findByText("Salat")).closest(
    ".srec",
  ) as HTMLElement;
  expect(
    within(salat).getByRole("button", { name: "Portionen verringern" }),
  ).toBeDisabled();
});

test("removing a recipe sends the DELETE and drops the row", async () => {
  const backend = stubBackend(fixture());
  renderPage();

  const risotto = (await screen.findByText("Risotto")).closest(
    ".srec",
  ) as HTMLElement;
  fireEvent.click(
    within(risotto).getByRole("button", {
      name: "Rezept von der Liste entfernen",
    }),
  );
  expect(last(backend)).toEqual({
    method: "DELETE",
    path: "/api/v1/shopping/recipes/1",
    body: undefined,
  });
  await waitFor(() =>
    expect(screen.queryByText("Risotto")).not.toBeInTheDocument(),
  );
  expect(screen.getByText("Salat")).toBeInTheDocument();
});

test("own entries: add per POST, empty is ignored, remove per DELETE", async () => {
  const backend = stubBackend(fixture());
  const { container } = renderPage();

  const input = await screen.findByLabelText("Eigener Eintrag");
  // Enter submits the form; the button does the same.
  fireEvent.change(input, { target: { value: "Butter" } });
  fireEvent.submit(input.closest("form") as HTMLElement);
  expect(last(backend)).toEqual({
    method: "POST",
    path: "/api/v1/shopping/items",
    body: { name: "Butter" },
  });
  expect(await screen.findByText("Butter")).toBeInTheDocument();

  // An empty entry is ignored: no request at all.
  const before = backend.requests.length;
  fireEvent.submit(container.querySelector("form.addrow") as HTMLElement);
  expect(backend.requests).toHaveLength(before);

  fireEvent.click(
    screen.getByRole("button", { name: "Haferflocken entfernen" }),
  );
  expect(last(backend)).toEqual({
    method: "DELETE",
    path: "/api/v1/shopping/items/7",
    body: undefined,
  });
  await waitFor(() =>
    expect(screen.queryByText("Haferflocken")).not.toBeInTheDocument(),
  );
});

test("teilen opens the share sheet with the list as text", async () => {
  const backend = stubBackend(fixture());
  const share = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
  });
  renderPage();

  fireEvent.click(await screen.findByRole("button", { name: "Teilen" }));
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
  expect(share).toHaveBeenCalledWith({
    title: "Einkaufsliste",
    text: shoppingText(backend.shopping),
  });
});

test("without a share sheet the text is copied and the toast appears", async () => {
  stubBackend(fixture());
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  renderPage();

  fireEvent.click(await screen.findByRole("button", { name: "Teilen" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  expect(writeText).toHaveBeenCalledWith(
    expect.stringContaining("- 500 g Mehl"),
  );
  expect(await screen.findByText("Liste kopiert")).toBeInTheDocument();
});

test("an aborted share is no error, a failed one is a toast", async () => {
  stubBackend(fixture());
  const share = vi.fn(() =>
    Promise.reject(new DOMException("Abgebrochen", "AbortError")),
  );
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
  });
  renderPage();

  fireEvent.click(await screen.findByRole("button", { name: "Teilen" }));
  await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
  expect(
    screen.queryByText("Die Liste konnte nicht geteilt werden."),
  ).not.toBeInTheDocument();

  share.mockImplementation(() => Promise.reject(new Error("kaputt")));
  fireEvent.click(screen.getByRole("button", { name: "Teilen" }));
  expect(
    await screen.findByText("Die Liste konnte nicht geteilt werden."),
  ).toBeInTheDocument();
});

test("Liste leeren asks first and then sends the DELETE", async () => {
  const backend = stubBackend(fixture());
  renderPage();

  fireEvent.click(await screen.findByRole("button", { name: "Liste leeren" }));
  const dialog = await screen.findByRole("dialog", { name: "Liste leeren" });
  // Cancelling keeps the list.
  fireEvent.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(backend.requests.filter((r) => r.method === "DELETE")).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Liste leeren" }));
  const confirm = await screen.findByRole("dialog", { name: "Liste leeren" });
  fireEvent.click(
    within(confirm).getByRole("button", { name: "Liste leeren" }),
  );
  expect(last(backend)).toEqual({
    method: "DELETE",
    path: "/api/v1/shopping",
    body: undefined,
  });
  expect(
    await screen.findByText("Noch nichts auf der Liste"),
  ).toBeInTheDocument();
});

test("an empty list shows the empty state and keeps the own-entry field", async () => {
  stubBackend({ recipes: [], sections: [] });
  renderPage();

  expect(
    await screen.findByText("Noch nichts auf der Liste"),
  ).toBeInTheDocument();
  const link = screen.getByRole("link", { name: "Rezepte ansehen" });
  expect(link).toHaveAttribute("href", "/rezepte");
  expect(screen.getByText("Eigener Eintrag")).toBeInTheDocument();
  expect(screen.getByLabelText("Eigener Eintrag")).toBeInTheDocument();
  expect(screen.queryByText(/erledigt/)).not.toBeInTheDocument();
});

test("a 401 mid-session locks the screen without an error toast", async () => {
  const backend = stubBackend(fixture());
  renderPage();

  fireEvent.click(await screen.findByRole("checkbox", { name: /Zwiebeln/ }));
  expect(await screen.findByText("2 von 5 erledigt")).toBeInTheDocument();

  // The session is gone now: the next call answers 401 and /me says guest.
  backend.me = GUEST;
  backend.fail = (request) =>
    request.path === "/api/v1/shopping/checked"
      ? { status: 401, error: "Sitzung abgelaufen" }
      : null;
  fireEvent.click(screen.getByRole("checkbox", { name: /Knoblauch/ }));

  expect(
    await screen.findByRole("heading", { level: 1, name: "Einkaufsliste" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Sitzung abgelaufen")).not.toBeInTheDocument();
});

test("a load error shows the message and an empty list", async () => {
  const backend = stubBackend(fixture());
  backend.fail = (request) =>
    request.path === "/api/v1/shopping" && request.method === "GET"
      ? { status: 500, error: "Der Server hat frei" }
      : null;
  renderPage();

  expect(await screen.findByText("Der Server hat frei")).toBeInTheDocument();
  expect(screen.getByText("Noch nichts auf der Liste")).toBeInTheDocument();
  expect(backend.requests.map((call) => call.path)).toContain("/api/v1/me");
});

test("quick ticks: only the newest answer replaces the list", async () => {
  const backend = stubBackend(fixture());
  const releases: Array<() => void> = [];
  backend.hold = (request) =>
    request.path === "/api/v1/shopping/checked"
      ? new Promise<void>((release) => {
          releases.push(release);
        })
      : null;
  renderPage();

  // Two ticks on the same row: the second request is the newer one.
  fireEvent.click(await screen.findByRole("checkbox", { name: /Zwiebeln/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Zwiebeln/ }));
  expect(releases).toHaveLength(2);

  // The newer answer arrives first, the older one after it: the older must not
  // overwrite the newer.
  releases[1]();
  await waitFor(() =>
    expect(
      screen.getByRole("checkbox", { name: /Zwiebeln/ }),
    ).not.toBeChecked(),
  );
  await act(async () => {
    releases[0]();
  });
  expect(screen.getByRole("checkbox", { name: /Zwiebeln/ })).not.toBeChecked();
});
