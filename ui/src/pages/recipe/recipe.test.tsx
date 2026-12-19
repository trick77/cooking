// Recipe detail: read-only guest view, the logged-in writes (rating, cooked,
// delete, shopping, collections), share, the servings converter and the load
// states.

import { act, fireEvent, screen, waitFor } from "@testing-library/react";

import { RecipePage } from "./index";
import {
  makeRecipe,
  ME_AUTH,
  ME_GUEST,
  renderPage,
  stubApi,
  stubContract,
} from "./testkit";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "clipboard");
});

beforeEach(() => {
  window.history.replaceState({}, "", "/rezepte/1");
});

test("guest: everything readable, rating and history counts visible", async () => {
  stubContract({
    me: ME_GUEST,
    recipe: makeRecipe({ cook_log: undefined }),
  });
  renderPage(<RecipePage id={1} />);
  expect(
    await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("img", { name: "Zürcher Geschnetzeltes" }),
  ).toHaveAttribute("src", "/api/v1/photos/7/large");

  const source = screen.getByText("Original ansehen").closest("a");
  expect(source).toHaveAttribute("href", "https://example.com/geschnetzeltes");
  expect(source).toHaveAttribute("target", "_blank");
  expect(source).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByText("übersetzt")).toBeInTheDocument();

  expect(screen.getByText("20 Min.")).toBeInTheDocument();
  expect(screen.getByText("25 Min.")).toBeInTheDocument();
  expect(screen.getByText("45 Min.")).toBeInTheDocument();
  expect(screen.getByLabelText("4 von 5 Sternen")).toBeInTheDocument();
  expect(screen.getByText(/zuletzt gekocht/)).toBeInTheDocument();
  expect(screen.getByText("3× gekocht")).toBeInTheDocument();
  expect(screen.getByText("Winter")).toBeInTheDocument();
  expect(screen.getByText("Klassiker")).toBeInTheDocument();
  expect(screen.getByText("Timer 5 Min.")).toBeInTheDocument();
  // The cook link carries the chosen servings (?p=).
  expect(screen.getByRole("link", { name: /Jetzt kochen/ })).toHaveAttribute(
    "href",
    "/rezepte/1/kochen?p=4",
  );
});

test("the description is rendered under the title", async () => {
  stubContract({
    me: ME_GUEST,
    recipe: makeRecipe({
      description: "Zartes Kalbfleisch in Rahm – der Sonntagsklassiker.",
    }),
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  expect(
    screen.getByText("Zartes Kalbfleisch in Rahm – der Sonntagsklassiker."),
  ).toBeInTheDocument();
});

test("guest: no cook history and no write controls", async () => {
  stubContract({ me: ME_GUEST, recipe: makeRecipe({ cook_log: undefined }) });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  expect(screen.queryByText("Löschen")).not.toBeInTheDocument();
  expect(
    screen.queryByText("Noch nie gekocht. Wird Zeit!"),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /von 5 Sternen/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Bearbeiten" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Eintragen" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Sammlung" }),
  ).not.toBeInTheDocument();

  // The write actions are there but locked to the login.
  expect(screen.getByRole("button", { name: "Heute gekocht" })).toHaveClass(
    "locked",
  );
  expect(
    screen.getByRole("button", { name: "Zur Einkaufsliste – Anmelden" }),
  ).toHaveClass("locked");
});

test("guest: a recipe without source shows no link", async () => {
  stubContract({
    me: ME_GUEST,
    recipe: makeRecipe({
      source_url: "",
      translated: false,
      photos: [],
    }),
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  expect(screen.queryByText("Original ansehen")).not.toBeInTheDocument();
  expect(screen.queryByText("übersetzt")).not.toBeInTheDocument();
  expect(document.querySelector(".gal-track")).not.toBeNull();
});

test("logged in: cook history with notes and delete buttons", async () => {
  stubContract({
    me: ME_AUTH,
    recipe: makeRecipe({
      cook_log: [
        { id: 11, cooked_on: "2026-11-30", note: "Mehr Sauce" },
        { id: 12, cooked_on: "2026-11-25", note: "" },
      ],
    }),
  });
  renderPage(<RecipePage id={1} />);

  await screen.findByText("Deine Bewertung");
  expect(screen.getByText("«Mehr Sauce»")).toBeInTheDocument();
  expect(screen.getByText("ohne Notiz")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Löschen" })).toHaveLength(2);
  expect(screen.getByRole("link", { name: "Bearbeiten" })).toHaveAttribute(
    "href",
    "/rezepte/1/bearbeiten",
  );
});

test("logged in: an empty history says so", async () => {
  stubContract({ me: ME_AUTH, recipe: makeRecipe({ cook_log: [] }) });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");
  expect(screen.getByText("Noch nie gekocht. Wird Zeit!")).toBeInTheDocument();
});

test("rating sends the value, a second tap on it clears the rating", async () => {
  const contract = stubContract({
    me: ME_AUTH,
    recipe: makeRecipe({ rating: 2 }),
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  fireEvent.click(screen.getByRole("button", { name: "4 von 5 Sternen" }));
  await waitFor(() => {
    expect(
      contract.calls.filter((call) => call.path === "/api/v1/recipes/1/rating"),
    ).toHaveLength(1);
  });
  const ratings = contract.calls.filter(
    (call) => call.path === "/api/v1/recipes/1/rating",
  );
  expect(ratings[0]).toMatchObject({ method: "PUT", body: { rating: 4 } });

  // The refetch shows the new rating; tapping it again clears it.
  await waitFor(() => {
    expect(contract.state.recipe.rating).toBe(4);
  });
  fireEvent.click(screen.getByRole("button", { name: "4 von 5 Sternen" }));
  await waitFor(() => {
    expect(
      contract.calls.filter((call) => call.path === "/api/v1/recipes/1/rating"),
    ).toHaveLength(2);
  });
  expect(
    contract.calls.filter(
      (call) => call.path === "/api/v1/recipes/1/rating",
    )[1],
  ).toMatchObject({ method: "PUT", body: { rating: null } });
  await waitFor(() => {
    expect(contract.state.recipe.rating).toBeNull();
  });
});

test("Heute gekocht logs a note and refetches the recipe", async () => {
  const contract = stubContract({
    me: ME_AUTH,
    recipe: makeRecipe({ cook_log: [] }),
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  fireEvent.click(screen.getByRole("button", { name: "Heute gekocht" }));
  const note = screen.getByRole("textbox", { name: "Notiz" });
  fireEvent.click(screen.getByRole("button", { name: "War perfekt" }));
  fireEvent.click(screen.getByRole("button", { name: "Mehr Sauce" }));
  expect(note).toHaveValue("War perfekt, Mehr Sauce");
  fireEvent.change(note, { target: { value: "Weniger Salz" } });

  fireEvent.click(screen.getByRole("button", { name: "Eintragen" }));
  await waitFor(() => {
    expect(
      contract.calls.filter(
        (call) =>
          call.method === "POST" && call.path === "/api/v1/recipes/1/cooked",
      ),
    ).toHaveLength(1);
  });
  expect(
    contract.calls.filter(
      (call) =>
        call.method === "POST" && call.path === "/api/v1/recipes/1/cooked",
    )[0],
  ).toMatchObject({ body: { note: "Weniger Salz" } });

  // The write re-fetches the recipe, so the entry shows up right away.
  expect(await screen.findByText("«Weniger Salz»")).toBeInTheDocument();
  expect(screen.getByText("4× gekocht")).toBeInTheDocument();
});

test("deleting a cook history entry deletes it and refetches", async () => {
  const contract = stubContract({
    me: ME_AUTH,
    recipe: makeRecipe({
      cooked_count: 2,
      cook_log: [
        { id: 11, cooked_on: "2026-11-30", note: "Mehr Sauce" },
        { id: 12, cooked_on: "2026-11-25", note: "Noch eine Notiz" },
      ],
    }),
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("«Mehr Sauce»");

  fireEvent.click(screen.getAllByRole("button", { name: "Löschen" })[0]);
  await waitFor(() => {
    expect(
      contract.calls.filter(
        (call) => call.path === "/api/v1/recipes/1/cooked/11",
      ),
    ).toHaveLength(1);
  });
  expect(
    contract.calls.filter(
      (call) => call.path === "/api/v1/recipes/1/cooked/11",
    )[0].method,
  ).toBe("DELETE");

  await waitFor(() => {
    expect(screen.queryByText("«Mehr Sauce»")).not.toBeInTheDocument();
  });
  expect(screen.getByText("«Noch eine Notiz»")).toBeInTheDocument();
  expect(screen.getByText("1× gekocht")).toBeInTheDocument();
});

test("the servings stepper rescales the amounts and resets", async () => {
  stubContract({ me: ME_AUTH, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  expect(screen.getByText("400 g")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Mehr Portionen" }));
  expect(screen.getByText("500 g")).toBeInTheDocument();
  expect(
    screen.getByText(/Mengen umgerechnet von 4 auf 5 Portionen/),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByText("Zurück"));
  expect(screen.getByText("400 g")).toBeInTheDocument();

  // A null amount stays empty whatever the servings.
  const saltRow = screen.getByText("Salz").closest("li");
  expect(saltRow?.querySelector(".amt")?.textContent).toBe("");

  // Never below one portion.
  const less = screen.getByRole("button", { name: "Weniger Portionen" });
  fireEvent.click(less);
  fireEvent.click(screen.getByRole("button", { name: "Weniger Portionen" }));
  fireEvent.click(screen.getByRole("button", { name: "Weniger Portionen" }));
  expect(
    screen.getByText(/Mengen umgerechnet von 4 auf 1 Portionen/),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Weniger Portionen" }),
  ).toBeDisabled();
});

test("ingredients are grouped by their section", async () => {
  stubContract({
    me: ME_AUTH,
    recipe: makeRecipe({
      ingredients: [
        { amount: 1, unit: "", name: "Zwiebeln", note: "", section: "Sauce" },
        { amount: null, unit: "", name: "Salz", note: "", section: "" },
        { amount: 2, unit: "dl", name: "Rahm", note: "", section: "Sauce" },
      ],
    }),
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Rahm");

  expect(screen.getAllByText("Sauce")).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "Zutaten" })).toBeInTheDocument();
});

test("Zur Einkaufsliste puts the chosen servings and hints at the list", async () => {
  const contract = stubContract({ me: ME_AUTH, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  fireEvent.click(screen.getByRole("button", { name: "Mehr Portionen" }));
  fireEvent.click(screen.getByRole("button", { name: "Zur Einkaufsliste" }));

  await waitFor(() => {
    expect(contract.state.shopping).toEqual({ recipeId: 1, servings: 5 });
  });
  expect(
    await screen.findByText(/Zur Einkaufsliste hinzugefügt \(5 Portionen\)/),
  ).toBeInTheDocument();
});

test("Sammlung toggles the recipe in and out of a collection", async () => {
  const contract = stubContract({
    me: ME_AUTH,
    recipe: makeRecipe(),
    collections: [
      { id: 2, name: "Festessen", count: 1 },
      { id: 3, name: "Kuchen", count: 0 },
    ],
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  fireEvent.click(screen.getByRole("button", { name: "Sammlung" }));
  fireEvent.click(await screen.findByRole("button", { name: "Festessen" }));

  await waitFor(() => {
    expect(
      contract.state.recipe.collections.some((entry) => entry.id === 2),
    ).toBe(true);
  });
  fireEvent.click(screen.getByRole("button", { name: "Festessen" }));
  await waitFor(() => {
    expect(
      contract.state.recipe.collections.some((entry) => entry.id === 2),
    ).toBe(false);
  });
  expect(
    contract.calls
      .filter((call) => call.path === "/api/v1/collections/2/recipes/1")
      .map((call) => call.method),
  ).toEqual(["PUT", "DELETE"]);
});

test("share uses the Web Share API with title and public URL", async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  fireEvent.click(screen.getByRole("button", { name: "Teilen" }));
  await waitFor(() => {
    expect(share).toHaveBeenCalledWith({
      title: "Zürcher Geschnetzeltes",
      url: `${window.location.origin}/rezepte/1`,
    });
  });
});

test("share falls back to the clipboard and toasts «Link kopiert»", async () => {
  Reflect.deleteProperty(navigator, "share");
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  fireEvent.click(screen.getByRole("button", { name: "Teilen" }));
  await waitFor(() => {
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/rezepte/1`,
    );
  });
  expect(await screen.findByText("Link kopiert")).toBeInTheDocument();
});

test("an aborted share is not an error", async () => {
  const share = vi
    .fn()
    .mockRejectedValue(
      Object.assign(new Error("aborted"), { name: "AbortError" }),
    );
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "share", {
    value: share,
    configurable: true,
  });
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  fireEvent.click(screen.getByRole("button", { name: "Teilen" }));
  await waitFor(() => {
    expect(share).toHaveBeenCalled();
  });
  await act(async () => {});
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.queryByText("Link kopiert")).not.toBeInTheDocument();
});

test("404 shows «Rezept nicht gefunden» with a link to the library", async () => {
  stubApi((call) => {
    if (call.path === "/api/v1/recipes/9") {
      return { status: 404, json: { error: "Rezept nicht gefunden" } };
    }
    return { json: ME_GUEST };
  });
  renderPage(<RecipePage id={9} />);

  expect(await screen.findByText("Rezept nicht gefunden")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Zu den Rezepten" })).toHaveAttribute(
    "href",
    "/rezepte",
  );
});

test("a server error can be retried", async () => {
  let fail = true;
  stubApi((call) => {
    if (call.path === "/api/v1/recipes/1" && fail) {
      return {
        status: 500,
        json: { error: "Das Rezept konnte nicht geladen werden." },
      };
    }
    return { json: fail ? ME_GUEST : makeRecipe() };
  });
  renderPage(<RecipePage id={1} />);

  expect(
    await screen.findByText("Etwas ist schiefgelaufen"),
  ).toBeInTheDocument();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));
  expect(
    await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" }),
  ).toBeInTheDocument();
});

test("the gallery dots follow the scrolled photo", async () => {
  stubContract({
    me: ME_GUEST,
    recipe: makeRecipe({ photos: [{ id: 7 }, { id: 8 }] }),
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  const track = document.querySelector(".gal-track") as HTMLElement;
  expect(track).not.toBeNull();
  Object.defineProperty(track, "clientWidth", {
    value: 300,
    configurable: true,
  });
  Object.defineProperty(track, "scrollLeft", {
    value: 300,
    configurable: true,
  });
  fireEvent.scroll(track);

  const dots = document.querySelectorAll(".dots i");
  expect(dots).toHaveLength(2);
  expect(dots[0]).not.toHaveClass("on");
  expect(dots[1]).toHaveClass("on");
});

test("ingredient rows tick off with click and keyboard", async () => {
  stubContract({ me: ME_AUTH, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  const rowOf = (): HTMLElement =>
    screen.getByText("Kalbfleisch").closest("li") as HTMLElement;
  expect(rowOf()).toHaveAttribute("aria-checked", "false");
  fireEvent.click(rowOf());
  expect(rowOf()).toHaveAttribute("aria-checked", "true");
  fireEvent.keyDown(rowOf(), { key: " " });
  expect(rowOf()).toHaveAttribute("aria-checked", "false");
  fireEvent.keyDown(rowOf(), { key: "Enter" });
  expect(rowOf()).toHaveAttribute("aria-checked", "true");
});

test("write failures show the server's message as a toast", async () => {
  stubApi((call) => {
    if (call.path === "/api/v1/me") return { json: ME_AUTH };
    if (call.path === "/api/v1/recipes/1/rating") {
      return {
        status: 500,
        json: { error: "Die Bewertung konnte nicht gespeichert werden." },
      };
    }
    if (call.path === "/api/v1/shopping/recipes/1") {
      return {
        status: 500,
        json: { error: "Die Portionen konnten nicht geändert werden." },
      };
    }
    return { json: makeRecipe() };
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  fireEvent.click(screen.getByRole("button", { name: "5 von 5 Sternen" }));
  expect(
    await screen.findByText("Die Bewertung konnte nicht gespeichert werden."),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Zur Einkaufsliste" }));
  expect(
    await screen.findByText("Die Portionen konnten nicht geändert werden."),
  ).toBeInTheDocument();
});

test("the sheets close with Escape and with a backdrop click", async () => {
  stubContract({ me: ME_AUTH, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  fireEvent.click(screen.getByRole("button", { name: "Heute gekocht" }));
  await screen.findByRole("dialog");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Sammlung" }));
  await screen.findByRole("dialog");
  fireEvent.click(document.querySelector(".backdrop") as HTMLElement);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("a failing clipboard copy says so", async () => {
  Reflect.deleteProperty(navigator, "share");
  const writeText = vi.fn().mockRejectedValue(new Error("no clipboard"));
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: makeRecipe() });
  renderPage(<RecipePage id={1} />);
  await screen.findByRole("heading", { name: "Zürcher Geschnetzeltes" });

  fireEvent.click(screen.getByRole("button", { name: "Teilen" }));
  expect(
    await screen.findByText("Der Link konnte nicht kopiert werden."),
  ).toBeInTheDocument();
});

test("a failed collections load shows an empty list", async () => {
  stubApi((call) => {
    if (call.path === "/api/v1/me") return { json: ME_AUTH };
    if (call.path === "/api/v1/collections") {
      return {
        status: 500,
        json: { error: "Die Sammlungen konnten nicht geladen werden." },
      };
    }
    return { json: makeRecipe() };
  });
  renderPage(<RecipePage id={1} />);
  await screen.findByText("Deine Bewertung");

  fireEvent.click(screen.getByRole("button", { name: "Sammlung" }));
  expect(await screen.findByText("Noch keine Sammlungen.")).toBeInTheDocument();
});
