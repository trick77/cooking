// The app frame: tabs/sidebar per breakpoint, guest locks, login state,
// navigation between pages and the theme switch in the "Mehr" sheet.
// The API is stubbed on a URL predicate; there is no backend in tests.

import { fireEvent, render, screen } from "@testing-library/react";

import { App } from "./App";

function respond(body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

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
    vi.fn((input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("/api/v1/me")) {
        return respond(
          name === undefined
            ? { authenticated: false, import: false }
            : { authenticated: true, name, import: true },
        );
      }
      if (url.includes("/api/v1/collections")) {
        return respond({ collections: [{ id: 1, name: "Gäste", count: 2 }] });
      }
      return respond({});
    }),
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, "", "/");
});

afterEach(() => {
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
    await screen.findByRole("heading", { level: 1, name: "Heute" }),
  ).toBeInTheDocument();
  for (const label of ["Heute", "Rezepte", "Hinzufügen", "Einkauf"]) {
    expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  }
  // Guests are locked out of Hinzufügen and Einkauf: exactly two badges.
  expect(container.querySelectorAll(".slock, .tlock")).toHaveLength(2);
  expect(await screen.findByText("Anmelden")).toBeInTheDocument();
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
  await screen.findByRole("heading", { level: 1, name: "Heute" });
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
    await screen.findByRole("heading", { level: 1, name: "Heute" }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByText("Rezepte"));
  expect(
    screen.getByRole("heading", { level: 1, name: "Rezepte" }),
  ).toBeInTheDocument();
  expect(window.location.pathname).toBe("/rezepte");

  fireEvent.click(screen.getByText("Einkauf"));
  expect(
    screen.getByRole("heading", { level: 1, name: "Einkauf" }),
  ).toBeInTheDocument();
  expect(window.location.pathname).toBe("/einkauf");
});

test("the Mehr sheet switches the theme and persists it", async () => {
  stubBackend({ desktop: true });
  const meta = document.createElement("meta");
  meta.setAttribute("name", "theme-color");
  document.head.appendChild(meta);

  const { unmount } = render(<App />);
  expect(await screen.findByText("Anmelden")).toBeInTheDocument();

  // The sidebar's account entry opens the "Mehr" sheet.
  fireEvent.click(screen.getByText("Anmelden"));
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  fireEvent.click(screen.getByText("Dunkel"));
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
  expect(meta).toHaveAttribute("content", "#18120F");
  expect(window.localStorage.getItem("cooking-theme")).toBe("dark");

  // A fresh mount reads the persisted mode.
  unmount();
  render(<App />);
  await screen.findByRole("heading", { level: 1, name: "Heute" });
  expect(document.documentElement).toHaveAttribute("data-theme", "dark");
});
