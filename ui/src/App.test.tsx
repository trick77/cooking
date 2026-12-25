// The app frame: tabs/sidebar per breakpoint, guest locks, login state,
// navigation between pages and the theme switch in the "Mehr" sheet.
// The API is stubbed on a URL predicate; there is no backend in tests.

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { App } from "./App";

function respond(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

// Every /api/v1 path a mounted page may ask, answered per the contract in
// api/types.ts (snake_case, `{ recipes: [] }`-style envelopes).
const API: Record<string, unknown> = {
  "GET /api/v1/home": { season: "winter", rows: [], recent: [] },
  "GET /api/v1/home/surprise": { recipe: null },
  "GET /api/v1/recipes": { recipes: [] },
  "GET /api/v1/tags": { tags: [] },
  "GET /api/v1/cuisines": { cuisines: [] },
  "GET /api/v1/collections": {
    collections: [{ id: 1, name: "Gäste", count: 2 }],
  },
  "GET /api/v1/shopping": { recipes: [], sections: [] },
};

// Unknown API calls are a stub gap: they must fail the test (see the afterEach)
// instead of being answered with `{}`, which crashes the pages on missing
// fields far away from the cause.
const unexpected: string[] = [];

// desktop = the sidebar layout (>= 768 px); false is the phone tab bar.
function stubBackend(options: { desktop?: boolean; name?: string } = {}) {
  const { desktop = false, name } = options;
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: query.startsWith("(min-width") ? desktop : false,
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
      const key = `${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`;
      const body =
        key === "GET /api/v1/me"
          ? name === undefined
            ? { authenticated: false, import: false }
            : { authenticated: true, name, import: true }
          : API[key];
      if (body === undefined) {
        unexpected.push(`${key}${url.search}`);
        throw new Error(`unexpected API call: ${key}${url.search}`);
      }
      return respond(body);
    }),
  );
}

beforeEach(() => {
  unexpected.length = 0;
  window.localStorage.clear();
  window.history.pushState({}, "", "/");
});

afterEach(() => {
  expect(unexpected).toEqual([]);
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.remove());
});

test("guest sees the four tabs with lock badges and Anmelden", async () => {
  stubBackend({ desktop: true });
  const { container } = render(<App />);

  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: "Was kochen wir heute?",
    }),
  ).toBeInTheDocument();
  for (const label of ["Heute", "Rezepte", "Hinzufügen", "Einkauf"]) {
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  }
  // Guests are locked out of Hinzufügen and Einkauf: exactly two badges.
  expect(container.querySelectorAll(".slock, .tlock")).toHaveLength(2);
  // The sidebar's account entry reads "Anmelden".
  const sidebar = container.querySelector<HTMLElement>(".sidebar")!;
  expect(await within(sidebar).findByText("Anmelden")).toBeInTheDocument();
  expect(document.documentElement).toHaveAttribute("data-theme", "light");
});

test("the phone tab bar shows the four tabs with lock badges", async () => {
  stubBackend();
  const { container } = render(<App />);

  const tabbar = container.querySelector(".tabbar");
  expect(tabbar).not.toBeNull();
  expect(tabbar!.querySelectorAll(".tab")).toHaveLength(4);
  expect(tabbar!.querySelectorAll(".tlock")).toHaveLength(2);
  // The raised centre button is Hinzufügen.
  expect(tabbar!.querySelector(".tab.add")).toHaveTextContent("Hinzufügen");
  for (const label of ["Heute", "Rezepte", "Hinzufügen", "Einkauf"]) {
    expect(tabbar!).toHaveTextContent(label);
  }
  await screen.findByRole("heading", {
    level: 1,
    name: "Was kochen wir heute?",
  });
});

test("logged in: the name shows and the locks are gone", async () => {
  stubBackend({ desktop: true, name: "Lena" });
  const { container } = render(<App />);

  expect(await screen.findByText("Lena")).toBeInTheDocument();
  expect(container.querySelectorAll(".slock, .tlock")).toHaveLength(0);
  expect(screen.queryByText("Anmelden")).not.toBeInTheDocument();
});

test("navigating via a tab changes the page", async () => {
  stubBackend();
  render(<App />);

  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: "Was kochen wir heute?",
    }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByText("Rezepte"));
  expect(
    screen.getByRole("heading", { level: 1, name: "Rezepte" }),
  ).toBeInTheDocument();
  expect(window.location.pathname).toBe("/rezepte");

  // Guests get the locked screen on the shopping tab.
  fireEvent.click(screen.getByText("Einkauf"));
  expect(
    screen.getByRole("heading", { level: 1, name: "Einkaufsliste" }),
  ).toBeInTheDocument();
  expect(window.location.pathname).toBe("/einkauf");
});

test("the Mehr sheet switches the theme and persists it", async () => {
  stubBackend({ desktop: true });
  const meta = document.createElement("meta");
  meta.setAttribute("name", "theme-color");
  document.head.appendChild(meta);

  const { container, unmount } = render(<App />);
  const sidebar = container.querySelector<HTMLElement>(".sidebar")!;
  expect(await within(sidebar).findByText("Anmelden")).toBeInTheDocument();

  // The sidebar's account entry opens the "Mehr" sheet.
  fireEvent.click(within(sidebar).getByText("Anmelden"));
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  fireEvent.click(screen.getByText("Dunkel"));
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  expect(meta).toHaveAttribute("content", "#101A14");
  expect(window.localStorage.getItem("cooking-theme")).toBe("dark");

  // A fresh mount reads the persisted mode.
  unmount();
  render(<App />);
  await screen.findByRole("heading", {
    level: 1,
    name: "Was kochen wir heute?",
  });
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
});

test("a failed sign-in says so once and takes the parameter out of the URL", async () => {
  window.history.pushState({}, "", "/?auth_error=1&weiter=1");
  stubBackend();
  render(<App />);
  expect(
    await screen.findByText(
      "Die Anmeldung hat nicht geklappt. Hast du Zugang zu Cooking?",
    ),
  ).toBeInTheDocument();
  expect(window.location.search).toBe("?weiter=1");
});

function sizeView(view: HTMLElement, scrollHeight: number, clientHeight = 200) {
  Object.defineProperty(view, "scrollHeight", {
    value: scrollHeight,
    configurable: true,
  });
  Object.defineProperty(view, "clientHeight", {
    value: clientHeight,
    configurable: true,
  });
}

test("a navigation starts at the top, back returns to the saved position", async () => {
  stubBackend();
  render(<App />);
  const view = document.querySelector("main.view") as HTMLElement;
  Object.defineProperty(view, "scrollTop", {
    value: 42,
    writable: true,
    configurable: true,
  });
  sizeView(view, 1000);
  fireEvent.scroll(view);

  // A navigation by click: the page starts at the top.
  fireEvent.click(screen.getAllByText("Rezepte")[0]);
  await waitFor(() => expect(window.location.pathname).toBe("/rezepte"));
  expect(view.scrollTop).toBe(0);

  // Back to the entry the scroll position was saved for: restored. The key is
  // the one of the entry ("" for a browser-made one).
  window.history.replaceState({ app: true, key: "" }, "", "/");
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(view.scrollTop).toBe(42);
});

test("the scroll restore waits until the returning page is tall enough", async () => {
  stubBackend();
  render(<App />);
  const view = document.querySelector("main.view") as HTMLElement;
  Object.defineProperty(view, "scrollTop", {
    value: 300,
    writable: true,
    configurable: true,
  });
  sizeView(view, 100); // far too short for the target
  fireEvent.scroll(view);

  fireEvent.click(screen.getAllByText("Rezepte")[0]);
  await waitFor(() => expect(window.location.pathname).toBe("/rezepte"));
  window.history.replaceState({ app: true, key: "" }, "", "/");
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(view.scrollTop).toBe(0); // clamped away if it were set now

  // The returning page renders its data and grows: the restore lands then.
  sizeView(view, 1000);
  view.appendChild(document.createElement("div"));
  await waitFor(() => expect(view.scrollTop).toBe(300));
});
