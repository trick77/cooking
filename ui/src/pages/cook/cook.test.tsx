// Cook mode: paging, the current step's ingredients, the "Alle Zutaten" sheet,
// the step timers (with fake timers) and the screen wake lock.

import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { resetAudio } from "./beep";
import { CookPage } from "./index";
import {
  makeRecipe,
  ME_GUEST,
  renderPage,
  stubApi,
  stubContract,
} from "../recipe/testkit";

function cookRecipe() {
  return makeRecipe({
    ingredients: [
      { amount: 2, unit: "Stk", name: "Zwiebeln", note: "", section: "" },
      { amount: 400, unit: "g", name: "Kalbfleisch", note: "", section: "" },
      { amount: null, unit: "", name: "Salz", note: "", section: "" },
    ],
    steps: [
      {
        text: "Die Zwiebeln hacken und das Kalbfleisch anbraten.",
        timer_min: null,
      },
      { text: "Mit Rahm ablöschen und köcheln lassen.", timer_min: 5 },
      { text: "Mit Salz abschmecken.", timer_min: null },
    ],
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetAudio();
  Reflect.deleteProperty(navigator, "wakeLock");
  Reflect.deleteProperty(navigator, "vibrate");
  Reflect.deleteProperty(document, "visibilityState");
});

beforeEach(() => {
  window.history.replaceState({}, "", "/rezepte/1/kochen");
});

test("pages through the steps one at a time and finishes back on the recipe", async () => {
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);

  expect(
    await screen.findByText(
      "Die Zwiebeln hacken und das Kalbfleisch anbraten.",
    ),
  ).toBeInTheDocument();
  expect(document.querySelector(".cook-count")).toHaveTextContent(
    "Schritt 1 von 3",
  );
  expect(document.querySelectorAll(".cook-prog i.on")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Zurück" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(
    screen.getByText("Mit Rahm ablöschen und köcheln lassen."),
  ).toBeInTheDocument();
  expect(document.querySelector(".cook-count")).toHaveTextContent(
    "Schritt 2 von 3",
  );
  expect(document.querySelectorAll(".cook-prog i.on")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Zurück" })).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "Zurück" }));
  expect(
    screen.getByText("Die Zwiebeln hacken und das Kalbfleisch anbraten."),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(screen.getByText("Mit Salz abschmecken.")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Weiter" }),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
  expect(window.location.pathname).toBe("/rezepte/1");
});

test("shows only the ingredients of the current step", async () => {
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");

  expect(document.querySelectorAll(".cook-ing li")).toHaveLength(2);
  expect(screen.getByText("2 Stk")).toBeInTheDocument();
  expect(screen.getByText("400 g")).toBeInTheDocument();
  expect(screen.queryByText("Salz")).not.toBeInTheDocument();

  // Step 2 mentions nothing new.
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(
    screen.getByText("Nichts Neues – alles ist schon im Topf."),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(document.querySelectorAll(".cook-ing li")).toHaveLength(1);
  expect(screen.getByText("Salz")).toBeInTheDocument();
});

test("«Alle Zutaten» opens the whole list with its own stepper", async () => {
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");

  fireEvent.click(screen.getByRole("button", { name: "Alle Zutaten" }));
  expect(
    screen.getByRole("heading", { name: "Alle Zutaten" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Salz")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Mehr Portionen" }));
  fireEvent.click(screen.getByRole("button", { name: "Mehr Portionen" }));
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByText("600 g")).toBeInTheDocument();
  expect(sheet.getByText("3 Stk")).toBeInTheDocument();
  expect(
    sheet.getByText(/Mengen umgerechnet von 4 auf 6 Portionen/),
  ).toBeInTheDocument();

  // The reset link goes back to the recipe's own servings.
  fireEvent.click(sheet.getByText("Zurück"));
  expect(sheet.getByText("400 g")).toBeInTheDocument();

  // The scaling also applies to the step's own list once the sheet is closed.
  fireEvent.click(sheet.getByRole("button", { name: "Mehr Portionen" }));
  fireEvent.click(sheet.getByRole("button", { name: "Mehr Portionen" }));
  fireEvent.click(screen.getByRole("button", { name: "Schliessen" }));
  expect(document.querySelector(".cook-ing")).toHaveTextContent("3 Stk");
});

test("the step timer counts down, pauses, runs out and vibrates", async () => {
  const vibrate = vi.fn();
  Object.defineProperty(navigator, "vibrate", {
    value: vibrate,
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));

  const idle = screen.getByRole("button", { name: /Timer starten/ });
  expect(idle).toHaveTextContent("05:00");
  vi.useFakeTimers();

  fireEvent.click(idle);
  expect(
    screen.getByRole("button", { name: /tippen für Pause/ }),
  ).toHaveTextContent("05:00");
  expect(document.querySelector(".timer")).toHaveClass("run");

  act(() => {
    vi.advanceTimersByTime(61_000);
  });
  expect(
    screen.getByRole("button", { name: /tippen für Pause/ }),
  ).toHaveTextContent("03:59");

  // Pause freezes the remaining time.
  fireEvent.click(screen.getByRole("button", { name: /tippen für Pause/ }));
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(
    screen.getByRole("button", { name: /pausiert – weiter/ }),
  ).toHaveTextContent("03:59");

  // Resume, then let it run out: done state plus a vibration.
  fireEvent.click(screen.getByRole("button", { name: /pausiert – weiter/ }));
  act(() => {
    vi.advanceTimersByTime(4 * 60_000);
  });
  expect(
    screen.getByRole("button", { name: /Fertig! Nochmal starten/ }),
  ).toHaveTextContent("00:00");
  expect(document.querySelector(".timer")).toHaveClass("done");
  expect(vibrate).toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Timer zurücksetzen" }));
  expect(
    screen.getByRole("button", { name: /Timer starten/ }),
  ).toHaveTextContent("05:00");
});

test("a running timer stays visible on the other steps and jumps back", async () => {
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  vi.useFakeTimers();

  fireEvent.click(screen.getByRole("button", { name: /Timer starten/ }));
  act(() => {
    vi.advanceTimersByTime(30_000);
  });
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));

  expect(document.querySelector(".cook-running")).toHaveTextContent(
    "Schritt 2 · 04:30",
  );
  fireEvent.click(screen.getByRole("button", { name: /Schritt 2/ }));
  expect(
    screen.getByText("Mit Rahm ablöschen und köcheln lassen."),
  ).toBeInTheDocument();
  expect(document.querySelector(".cook-running")).toBeNull();
});

test("asks for a screen wake lock and releases it on unmount", async () => {
  const release = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn().mockResolvedValue({ release });
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  const { unmount } = renderPage(<CookPage id={1} />);

  expect(await screen.findByText("Bildschirm bleibt an")).toBeInTheDocument();
  expect(request).toHaveBeenCalledWith("screen");

  unmount();
  await waitFor(() => {
    expect(release).toHaveBeenCalled();
  });
});

test("re-requests the wake lock when the tab becomes visible again", async () => {
  const release = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn().mockResolvedValue({ release });
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Bildschirm bleibt an");

  Object.defineProperty(document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  fireEvent(document, new Event("visibilitychange"));
  expect(screen.queryByText("Bildschirm bleibt an")).not.toBeInTheDocument();

  Object.defineProperty(document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => {
    expect(request).toHaveBeenCalledTimes(2);
  });
  expect(await screen.findByText("Bildschirm bleibt an")).toBeInTheDocument();
});

test("works without wakeLock support and without a granted lock", async () => {
  Reflect.deleteProperty(navigator, "wakeLock");
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");
  expect(screen.queryByText("Bildschirm bleibt an")).not.toBeInTheDocument();

  const request = vi.fn().mockRejectedValue(new Error("denied"));
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  });
  renderPage(<CookPage id={1} />);
  await act(async () => {});
  expect(request).toHaveBeenCalledWith("screen");
  expect(screen.queryAllByText("Bildschirm bleibt an")).toHaveLength(0);
});

test("closing the cook mode goes back to the recipe", async () => {
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");

  fireEvent.click(screen.getByRole("button", { name: "Kochmodus beenden" }));
  expect(window.location.pathname).toBe("/rezepte/1");
});

test("a recipe without steps says so", async () => {
  stubContract({ me: ME_GUEST, recipe: makeRecipe({ steps: [] }) });
  renderPage(<CookPage id={1} />);

  expect(await screen.findByText("Keine Schritte")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Fertig" })).toBeInTheDocument();
});

test("a failed load can be retried", async () => {
  let fail = true;
  stubApi((call) => {
    if (call.path === "/api/v1/recipes/1" && fail) {
      return {
        status: 500,
        json: { error: "Das Rezept konnte nicht geladen werden." },
      };
    }
    return { json: fail ? ME_GUEST : cookRecipe() };
  });
  renderPage(<CookPage id={1} />);

  expect(
    await screen.findByText("Etwas ist schiefgelaufen"),
  ).toBeInTheDocument();
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));
  expect(await screen.findByText("Zürcher Geschnetzeltes")).toBeInTheDocument();
});

test("releases a wake lock that arrives after unmount", async () => {
  let grant: (sentinel: unknown) => void = () => {};
  const release = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn(
    () =>
      new Promise((resolve) => {
        grant = resolve;
      }),
  );
  Object.defineProperty(navigator, "wakeLock", {
    value: { request },
    configurable: true,
  });
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  const { unmount } = renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");

  unmount();
  grant({ release });
  await act(async () => {});
  expect(request).toHaveBeenCalledWith("screen");
  expect(release).toHaveBeenCalled();
});

test("a finished timer of another step waits as Fertig until tapped", async () => {
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  vi.useFakeTimers();

  fireEvent.click(screen.getByRole("button", { name: /Timer starten/ }));
  act(() => {
    vi.advanceTimersByTime(5 * 60_000 + 500);
  });
  expect(document.querySelector(".timer")).toHaveClass("done");

  // Move on: the finished timer waits in the pill row as "Fertig".
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  const row = document.querySelector(".cook-running");
  expect(row).toHaveTextContent("Schritt 2 · Fertig");

  // Tapping it jumps to its step and clears the marker; the step's timer is
  // fresh again.
  fireEvent.click(screen.getByRole("button", { name: /Schritt 2 · Fertig/ }));
  expect(
    screen.getByText("Mit Rahm ablöschen und köcheln lassen."),
  ).toBeInTheDocument();
  expect(document.querySelector(".cook-running")).toBeNull();
  expect(
    screen.getByRole("button", { name: /Timer starten/ }),
  ).toBeInTheDocument();
});

test("a finished timer beeps through the context the start tap armed", async () => {
  const start = vi.fn();
  const AudioContextStub = vi.fn(function (this: Record<string, unknown>) {
    this.currentTime = 0;
    this.destination = {};
    this.resume = vi.fn().mockResolvedValue(undefined);
    this.createOscillator = () => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start,
      stop: vi.fn(),
    });
    this.createGain = () => ({
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    });
  });
  vi.stubGlobal("AudioContext", AudioContextStub);
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} />);
  await screen.findByText("Die Zwiebeln hacken und das Kalbfleisch anbraten.");
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  vi.useFakeTimers();

  // The start tap arms the audio (iOS starts audio only from a gesture).
  fireEvent.click(screen.getByRole("button", { name: /Timer starten/ }));
  expect(AudioContextStub).toHaveBeenCalled();

  act(() => {
    vi.advanceTimersByTime(5 * 60_000 + 500);
  });
  expect(start).toHaveBeenCalled();
});

test("cook mode starts from the servings chosen on the recipe page", async () => {
  stubContract({ me: ME_GUEST, recipe: cookRecipe() });
  renderPage(<CookPage id={1} initialServings={8} />);
  await screen.findByText("Kochmodus · 8 Portionen");
  // The amounts are scaled to the chosen servings (the recipe's own are 4).
  fireEvent.click(screen.getByRole("button", { name: "Alle Zutaten" }));
  expect(screen.getAllByText("4 Stk").length).toBeGreaterThan(0);
  expect(screen.getAllByText("800 g").length).toBeGreaterThan(0);
});
