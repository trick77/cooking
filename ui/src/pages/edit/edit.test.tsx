// The add/edit screens: the "Hinzufügen" choice, the URL import and the
// form with save, conflicts, photos and delete. The API is stubbed on a URL
// predicate; there is no backend in tests.

import { fireEvent, render, screen } from "@testing-library/react";

import { AuthProvider } from "../../app/auth";
import { CollectionsProvider } from "../../app/collections";
import { Shell } from "../../app/Shell";
import { ThemeProvider } from "../../app/theme";
import { ToastProvider } from "../../app/toast";
import type { Recipe, RecipeInput } from "../../api/types";
import { AMOUNT_PROBLEM } from "./amount";
import { EditPage } from "./index";

interface ApiCall {
  method: string;
  path: string;
  body: unknown;
  form: FormData | null;
}

interface Answer {
  status?: number;
  body?: unknown;
}

type Handler = (
  call: ApiCall,
) => Answer | undefined | Promise<Answer | undefined>;

function respond(answer: Answer): Promise<Response> {
  const status = answer.status ?? 200;
  return Promise.resolve(
    new Response(status === 204 ? null : JSON.stringify(answer.body ?? {}), {
      status,
    }),
  );
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// stubApi answers anything below /api/ through the handler and records the
// calls; anything else answers 200 {}.
function stubApi(handler: Handler): ApiCall[] {
  const calls: ApiCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), window.location.origin);
      const method = (init?.method ?? "GET").toUpperCase();
      const isForm = init?.body instanceof FormData;
      const body =
        !isForm && typeof init?.body === "string"
          ? (JSON.parse(init.body) as unknown)
          : null;
      const call: ApiCall = {
        method,
        path: url.pathname + url.search,
        body,
        form: isForm ? (init?.body as FormData) : null,
      };
      if (!url.pathname.startsWith("/api/")) return respond({ body: {} });
      calls.push(call);
      return Promise.resolve(handler(call))
        .then(
          (answer) =>
            answer ?? { status: 404, body: { error: "nicht gefunden" } },
        )
        .then(respond);
    }),
  );
  return calls;
}

const ME = { authenticated: true, import: true };

// stubBackend adds the session and the vocabularies the form loads.
function stubBackend(handler: Handler, me: unknown = ME): ApiCall[] {
  return stubApi((call) => {
    if (call.path === "/api/v1/me") return { body: me };
    if (call.path === "/api/v1/tags")
      return { body: { tags: ["Ofen", "Käse"] } };
    if (call.path === "/api/v1/cuisines") {
      return { body: { cuisines: ["Schweizer", "Italienisch"] } };
    }
    return handler(call);
  });
}

function renderPage(id?: number) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CollectionsProvider>
            <Shell>
              <EditPage id={id} />
            </Shell>
          </CollectionsProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
}

const RECIPE: Recipe = {
  id: 3,
  title: "Risotto",
  description: "Cremig rühren.",
  source_url: "https://example.com/risotto",
  translated: false,
  cuisine: "Italienisch",
  servings: 2,
  prep_min: 10,
  cook_min: 20,
  total_min: 30,
  seasons: ["autumn"],
  tags: ["Pfanne"],
  rating: null,
  last_cooked: null,
  cooked_count: 0,
  photos: [{ id: 11 }],
  ingredients: [
    { amount: 300, unit: "g", name: "Reis", note: "", section: "Vorrat" },
  ],
  steps: [{ text: "Rühren.", timer_min: 10 }],
  collections: [],
};

beforeEach(() => {
  window.history.pushState({}, "", "/neu");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("guests see the locked screen instead of the form", async () => {
  stubBackend(() => undefined, { authenticated: false, import: false });
  renderPage();

  expect(
    await screen.findByRole("heading", {
      level: 1,
      name: "Rezepte hinzufügen",
    }),
  ).toBeInTheDocument();
  expect(screen.getByText(/braucht ein Konto/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Titel")).not.toBeInTheDocument();
});

test("every tab page header carries the MoreButton", async () => {
  stubBackend(() => undefined, { authenticated: true, import: false });
  renderPage();

  await screen.findByText("Von Hand");
  fireEvent.click(screen.getByRole("button", { name: "Mehr" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Zum Home-Bildschirm hinzufügen");
});

test("the locked screen's phone header carries the MoreButton too", async () => {
  stubBackend(() => undefined, { authenticated: false, import: false });
  const { container } = renderPage();

  await screen.findByRole("heading", {
    level: 1,
    name: "Rezepte hinzufügen",
  });
  const topbar = container.querySelector(".topbar.only-phone");
  expect(topbar).not.toBeNull();
  expect(topbar).toHaveTextContent("Anmelden");
});

test("while the session loads only a spinner is shown", () => {
  stubApi((call) =>
    call.path === "/api/v1/me"
      ? new Promise<Answer>(() => undefined)
      : undefined,
  );
  renderPage();

  expect(screen.getByRole("status", { name: "Lädt" })).toBeInTheDocument();
  expect(screen.queryByText("Von Hand")).not.toBeInTheDocument();
});

test("without the import flag the URL option is gone", async () => {
  stubBackend(() => undefined, { authenticated: true, import: false });
  renderPage();

  expect(await screen.findByText("Von Hand")).toBeInTheDocument();
  expect(screen.queryByText("Aus dem Web")).not.toBeInTheDocument();
});

test("creating a recipe by hand posts the exact input and navigates", async () => {
  const calls = stubBackend((call) => {
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return { body: { id: 7 } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Grossmutters Apfelwähe" },
  });
  fireEvent.change(screen.getByLabelText("Beschreibung"), {
    target: { value: "Klassisch aus dem Ofen." },
  });
  fireEvent.change(screen.getByLabelText("Quelle"), {
    target: { value: "https://example.com/wahe" },
  });
  fireEvent.change(screen.getByLabelText("Küche"), {
    target: { value: "Schweizer" },
  });
  fireEvent.change(screen.getByLabelText("Portionen"), {
    target: { value: "4" },
  });
  fireEvent.change(screen.getByLabelText("Vorbereitung"), {
    target: { value: "15" },
  });
  fireEvent.change(screen.getByLabelText("Kochen"), {
    target: { value: "30" },
  });
  // The total follows prep + cook until it is edited by hand.
  expect(screen.getByLabelText("Total")).toHaveValue(45);
  fireEvent.click(screen.getByRole("button", { name: "Herbst" }));

  fireEvent.change(screen.getByLabelText("Tag hinzufügen"), {
    target: { value: "Ofen" },
  });
  fireEvent.keyDown(screen.getByLabelText("Tag hinzufügen"), { key: "Enter" });
  // The suggestion chips appear once the vocabulary has loaded.
  fireEvent.click(await screen.findByRole("button", { name: "Käse" }));

  fireEvent.change(screen.getByLabelText("Menge der Zutat 1"), {
    target: { value: "1.5" },
  });
  fireEvent.change(screen.getByLabelText("Einheit der Zutat 1"), {
    target: { value: "kg" },
  });
  fireEvent.change(screen.getByLabelText("Name der Zutat 1"), {
    target: { value: "Äpfel" },
  });
  fireEvent.change(screen.getByLabelText("Notiz zur Zutat 1"), {
    target: { value: "geschält" },
  });
  fireEvent.change(screen.getByLabelText("Abteilung der Zutat 1"), {
    target: { value: "Gemüse & Früchte" },
  });
  fireEvent.change(screen.getByLabelText("Menge der Zutat 2"), {
    target: { value: "1/2" },
  });
  fireEvent.change(screen.getByLabelText("Einheit der Zutat 2"), {
    target: { value: "dl" },
  });
  fireEvent.change(screen.getByLabelText("Name der Zutat 2"), {
    target: { value: "Rahm" },
  });

  fireEvent.change(screen.getByLabelText("Schritt 1"), {
    target: { value: "Äpfel schneiden." },
  });
  fireEvent.change(screen.getByLabelText("Timer für Schritt 1"), {
    target: { value: "5" },
  });
  fireEvent.change(screen.getByLabelText("Schritt 2"), {
    target: { value: "Alles in den Ofen." },
  });

  // Rows added but left empty are dropped on save.
  fireEvent.click(screen.getByText("Zutat"));
  fireEvent.click(screen.getByText("Schritt"));

  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Rezept gespeichert.");

  const expected: RecipeInput = {
    title: "Grossmutters Apfelwähe",
    description: "Klassisch aus dem Ofen.",
    source_url: "https://example.com/wahe",
    translated: false,
    cuisine: "Schweizer",
    servings: 4,
    prep_min: 15,
    cook_min: 30,
    total_min: 45,
    seasons: ["autumn"],
    tags: ["Ofen", "Käse"],
    ingredients: [
      {
        amount: 1.5,
        unit: "kg",
        name: "Äpfel",
        note: "geschält",
        section: "Gemüse & Früchte",
      },
      { amount: 0.5, unit: "dl", name: "Rahm", note: "", section: "" },
    ],
    steps: [
      { text: "Äpfel schneiden.", timer_min: 5 },
      { text: "Alles in den Ofen.", timer_min: null },
    ],
    image_urls: [],
  };
  const post = calls.find(
    (call) => call.method === "POST" && call.path === "/api/v1/recipes",
  );
  expect(post?.body).toEqual(expected);
  expect(window.location.pathname).toBe("/rezepte/7");
});

test("the title is required and nothing is posted without it", async () => {
  const calls = stubBackend(() => undefined);
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.click(screen.getByText("Rezept speichern"));

  expect(
    await screen.findByText("Bitte gib einen Titel ein."),
  ).toBeInTheDocument();
  expect(calls.some((call) => call.path === "/api/v1/recipes")).toBe(false);
});

test("a similar title is hinted and force-saved with Trotzdem speichern", async () => {
  let posts = 0;
  const calls = stubBackend((call) => {
    if (call.method === "POST" && call.path.startsWith("/api/v1/recipes")) {
      posts += 1;
      if (posts === 1) {
        return {
          status: 409,
          body: {
            error: "Titel schon vergeben",
            similar: [{ id: 3, title: "Apfelwähe" }],
          },
        };
      }
      return { body: { id: 7 } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Apfelwähe" },
  });
  fireEvent.click(screen.getByText("Rezept speichern"));

  expect(
    await screen.findByText("Ein Rezept mit diesem Titel gibt es schon:"),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Apfelwähe" })).toHaveAttribute(
    "href",
    "/rezepte/3",
  );

  fireEvent.click(screen.getByText("Trotzdem speichern"));
  await screen.findByText("Rezept gespeichert.");

  expect(calls.some((call) => call.path === "/api/v1/recipes?force=1")).toBe(
    true,
  );
  expect(window.location.pathname).toBe("/rezepte/7");
});

test("a duplicate source url links the existing recipe and is not forced", async () => {
  const calls = stubBackend((call) => {
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return {
        status: 409,
        body: {
          error: "Quelle schon vorhanden",
          duplicate_of: { id: 9, title: "Shakshuka" },
        },
      };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Shakshuka" },
  });
  fireEvent.click(screen.getByText("Rezept speichern"));

  expect(
    await screen.findByText("Dieses Rezept hast du schon:"),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Shakshuka" })).toHaveAttribute(
    "href",
    "/rezepte/9",
  );
  expect(screen.queryByText("Trotzdem speichern")).not.toBeInTheDocument();
  expect(calls.every((call) => call.path !== "/api/v1/recipes?force=1")).toBe(
    true,
  );
});

// stubImportStream answers the import with a stream the test writes line by
// line; `signal` is the request's own.
function stubImportStream() {
  stubBackend(() => undefined);
  const rest = window.fetch;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
  });
  const seen: { signal?: AbortSignal | null } = {};
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).endsWith("/api/v1/import/url")) {
      return rest(input, init);
    }
    seen.signal = init?.signal;
    return Promise.resolve(
      new Response(stream, {
        headers: { "Content-Type": "application/x-ndjson" },
      }),
    );
  });
  const encoder = new TextEncoder();
  return {
    seen,
    write: (text: string) => controller.enqueue(encoder.encode(text)),
    send: (event: unknown) =>
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)),
    close: () => controller.close(),
    fail: () => controller.error(new TypeError("network error")),
  };
}

async function startImport() {
  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://www.example.com/rotkohl?utm_source=nl" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));
}

function currentStep(): HTMLElement | undefined {
  return screen
    .getAllByRole("listitem")
    .find((item) => item.getAttribute("aria-current") === "step");
}

test("the import shows the stage the server reports and can be cancelled", async () => {
  const stream = stubImportStream();
  renderPage();
  await startImport();

  expect(await screen.findByText("example.com")).toBeInTheDocument();
  expect(currentStep()).toHaveTextContent("Seite holen");

  // A line may arrive in pieces.
  stream.write('{"progress":{"stage":"read",');
  stream.write('"title":"Red Cabbage"}}\n');
  expect(await screen.findByText("«Red Cabbage»")).toBeInTheDocument();
  expect(currentStep()).toHaveTextContent("Rezept lesen");

  stream.send({
    progress: {
      stage: "write",
      title: "Red Cabbage",
      ingredients: 3,
      steps: 1,
    },
  });
  expect(await screen.findByText("3 Zutaten, 1 Schritt")).toBeInTheDocument();
  expect(currentStep()).toHaveTextContent("Zutaten und Schritte aufschreiben");

  // Cancel goes back to the URL field and stops the request.
  fireEvent.click(screen.getByText("Abbrechen"));
  expect(await screen.findByLabelText("Link zum Rezept")).toBeInTheDocument();
  expect(screen.queryByText("Seite holen")).not.toBeInTheDocument();
  expect(stream.seen.signal?.aborted).toBe(true);
});

test("a streamed import ends in the form", async () => {
  const stream = stubImportStream();
  renderPage();
  await startImport();
  stream.send({ progress: { stage: "fetch" } });
  stream.send({
    result: {
      draft: {
        title: "Rotkohl",
        description: "",
        source_url: "https://example.com/rotkohl",
        translated: false,
        cuisine: "",
        servings: 2,
        prep_min: 0,
        cook_min: 0,
        total_min: 0,
        seasons: [],
        tags: [],
        ingredients: [],
        steps: [],
        image_urls: [],
      },
    },
  });
  expect(await screen.findByLabelText("Titel")).toHaveValue("Rotkohl");
});

test("a streamed error shows its message, a cut stream the fallback", async () => {
  const failing = stubImportStream();
  const { unmount } = renderPage();
  await startImport();
  failing.send({ error: "Die Seite liess sich nicht laden.", status: 502 });
  expect(
    await screen.findByText("Die Seite liess sich nicht laden."),
  ).toBeInTheDocument();
  unmount();

  const cut = stubImportStream();
  renderPage();
  await startImport();
  cut.send({ progress: { stage: "read" } });
  cut.close();
  expect(
    await screen.findByText("Das Rezept konnte nicht importiert werden."),
  ).toBeInTheDocument();
});

test("a lost connection shows the German fallback, not the browser's text", async () => {
  const lost = stubImportStream();
  renderPage();
  await startImport();
  lost.send({ progress: { stage: "read", title: "Red Cabbage" } });
  await screen.findByText("«Red Cabbage»");
  lost.fail();
  expect(
    await screen.findByText("Das Rezept konnte nicht importiert werden."),
  ).toBeInTheDocument();
});

test("the import draft is the control step and is only saved on Speichern", async () => {
  const draft: RecipeInput = {
    title: "Rotkohl",
    description: "",
    source_url: "https://example.com/rotkohl",
    translated: true,
    cuisine: "",
    servings: 4,
    prep_min: 10,
    cook_min: 60,
    total_min: 70,
    seasons: ["winter"],
    tags: ["Eintopf"],
    ingredients: [
      { amount: 1, unit: "kg", name: "Rotkohl", note: "", section: "Vorrat" },
    ],
    steps: [{ text: "Kohl schneiden.", timer_min: null }],
    image_urls: ["https://img.example/1.jpg", "https://img.example/2.jpg"],
  };
  const calls = stubBackend((call) => {
    if (call.method === "POST" && call.path === "/api/v1/import/url") {
      return {
        body: { draft, similar: [{ id: 4, title: "Rotkohl Klassik" }] },
      };
    }
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return { body: { id: 8 } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://example.com/rotkohl" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));

  expect(
    await screen.findByText(
      "Übersetzt und auf metrische Einheiten umgerechnet – bitte kurz prüfen",
    ),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Titel")).toHaveValue("Rotkohl");
  expect(screen.getByLabelText("Name der Zutat 1")).toHaveValue("Rotkohl");
  expect(
    screen.getByRole("link", { name: "Original ansehen" }),
  ).toHaveAttribute("href", "https://example.com/rotkohl");
  expect(
    screen.getByRole("link", { name: "«Rotkohl Klassik»" }),
  ).toHaveAttribute("href", "/rezepte/4");
  // The control step is not a save: nothing was posted yet.
  expect(calls.some((call) => call.path === "/api/v1/recipes")).toBe(false);

  // The deselected thumbnail is left out of image_urls.
  fireEvent.click(screen.getByRole("checkbox", { name: "Bild 2 übernehmen" }));
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Rezept gespeichert.");

  const post = calls.find(
    (call) => call.method === "POST" && call.path === "/api/v1/recipes",
  );
  expect(post?.body).toMatchObject({
    title: "Rotkohl",
    translated: true,
    image_urls: ["https://img.example/1.jpg"],
  });
  expect(window.location.pathname).toBe("/rezepte/8");
});

test("an untranslated import asks the user to check it", async () => {
  stubBackend((call) => {
    if (call.path === "/api/v1/import/url") {
      return {
        body: {
          draft: {
            title: "Käsesuppe",
            description: "",
            source_url: "",
            translated: false,
            cuisine: "",
            servings: 2,
            prep_min: 0,
            cook_min: 0,
            total_min: 0,
            seasons: [],
            tags: [],
            ingredients: [],
            steps: [],
            image_urls: [],
          },
        },
      };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://example.com/kaesesuppe" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));

  expect(await screen.findByText("Bitte kurz prüfen")).toBeInTheDocument();
  expect(
    screen.queryByText(/Übersetzt und auf metrische Einheiten/),
  ).not.toBeInTheDocument();
});

test("an import duplicate links the existing recipe and shows no form", async () => {
  stubBackend((call) => {
    if (call.path === "/api/v1/import/url") {
      return { body: { duplicate_of: { id: 5, title: "Shakshuka" } } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://example.com/shak" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));

  expect(
    await screen.findByText("Dieses Rezept hast du schon:"),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Shakshuka" })).toHaveAttribute(
    "href",
    "/rezepte/5",
  );
  expect(screen.queryByLabelText("Titel")).not.toBeInTheDocument();
});

test("an import error shows the server message and can be retried", async () => {
  let attempts = 0;
  const calls = stubBackend((call) => {
    if (call.path === "/api/v1/import/url") {
      attempts += 1;
      return {
        status: 500,
        body: { error: "Die Seite konnte nicht gelesen werden." },
      };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://example.com/kaputt" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));

  expect(
    await screen.findByText("Die Seite konnte nicht gelesen werden."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByText("Nochmal versuchen"));
  expect(attempts).toBe(2);
  expect(
    calls.filter((call) => call.path === "/api/v1/import/url"),
  ).toHaveLength(2);
});

test("a chosen photo is downscaled and uploaded after the save", async () => {
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback: BlobCallback) =>
      callback(new Blob(["jpeg"], { type: "image/jpeg" })),
  );
  Object.assign(URL, {
    createObjectURL: () => "blob:vorschau",
    revokeObjectURL: () => undefined,
  });
  const createImageBitmap = vi.fn(() =>
    Promise.resolve({ width: 2000, height: 1000, close: vi.fn() }),
  );
  vi.stubGlobal("createImageBitmap", createImageBitmap);

  const upload = deferred<Answer>();
  const calls = stubBackend((call) => {
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return { body: { id: 7 } };
    }
    if (call.method === "POST" && call.path === "/api/v1/recipes/7/photos") {
      return upload.promise;
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Kuchen" },
  });
  fireEvent.change(screen.getByLabelText("Foto auswählen"), {
    target: {
      files: [new File(["fake"], "kuchen.jpg", { type: "image/jpeg" })],
    },
  });
  expect(
    await screen.findByRole("img", { name: "Neues Foto" }),
  ).toBeInTheDocument();
  expect(createImageBitmap).toHaveBeenCalled();
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 800);

  fireEvent.click(screen.getByText("Rezept speichern"));
  expect(
    await screen.findByText(/Foto 1 von 1 wird hochgeladen/),
  ).toBeInTheDocument();

  upload.resolve({ body: { id: 1 } });
  await screen.findByText("Rezept gespeichert.");

  const post = calls.find(
    (call) =>
      call.method === "POST" && call.path === "/api/v1/recipes/7/photos",
  );
  const sent = post?.form?.get("photo");
  expect(sent).toBeInstanceOf(File);
  expect((sent as File).name).toBe("kuchen.jpg");
  // The photo is uploaded after the recipe exists.
  const recipePost = calls.findIndex(
    (call) => call.method === "POST" && call.path === "/api/v1/recipes",
  );
  const photoPost = calls.findIndex(
    (call) =>
      call.method === "POST" && call.path === "/api/v1/recipes/7/photos",
  );
  expect(recipePost).toBeGreaterThanOrEqual(0);
  expect(photoPost).toBeGreaterThan(recipePost);
  expect(window.location.pathname).toBe("/rezepte/7");
});

test("a failed photo upload shows the server message and keeps the recipe", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback: BlobCallback) =>
      callback(new Blob(["jpeg"], { type: "image/jpeg" })),
  );
  Object.assign(URL, {
    createObjectURL: () => "blob:vorschau",
    revokeObjectURL: () => undefined,
  });
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.resolve({ width: 100, height: 50, close: vi.fn() })),
  );

  stubBackend((call) => {
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return { body: { id: 7 } };
    }
    if (call.method === "POST" && call.path === "/api/v1/recipes/7/photos") {
      return { status: 400, body: { error: "Das Foto ist zu gross." } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Kuchen" },
  });
  fireEvent.change(screen.getByLabelText("Foto auswählen"), {
    target: {
      files: [new File(["fake"], "kuchen.jpg", { type: "image/jpeg" })],
    },
  });
  await screen.findByRole("img", { name: "Neues Foto" });
  fireEvent.click(screen.getByText("Rezept speichern"));

  expect(await screen.findByText("Das Foto ist zu gross.")).toBeInTheDocument();
  expect(
    screen.getByText(/Das Rezept ist gespeichert, aber ein Foto/),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Zum Rezept" })).toHaveAttribute(
    "href",
    "/rezepte/7",
  );
  // The failed upload did not navigate away from the form.
  expect(window.location.pathname).toBe("/neu");
});

test("edit mode is prefilled and saves with PUT and photo deletion", async () => {
  const calls = stubBackend((call) => {
    if (call.method === "GET" && call.path === "/api/v1/recipes/3") {
      return { body: RECIPE };
    }
    if (call.method === "PUT" && call.path === "/api/v1/recipes/3") {
      return { body: RECIPE };
    }
    if (
      call.method === "DELETE" &&
      call.path === "/api/v1/recipes/3/photos/11"
    ) {
      return { status: 204 };
    }
    return undefined;
  });
  renderPage(3);

  const title = await screen.findByLabelText("Titel");
  expect(title).toHaveValue("Risotto");
  expect(screen.getByLabelText("Beschreibung")).toHaveValue("Cremig rühren.");
  expect(screen.getByLabelText("Name der Zutat 1")).toHaveValue("Reis");
  expect(screen.getByLabelText("Schritt 1")).toHaveValue("Rühren.");
  expect(
    await screen.findByRole("img", { name: "Vorhandenes Foto" }),
  ).toHaveAttribute("src", "/api/v1/photos/11/small");

  // Marking an existing photo removes it on save.
  fireEvent.click(
    screen.getByRole("button", { name: "Vorhandenes Foto entfernen" }),
  );
  fireEvent.change(title, { target: { value: "Risotto alla Milanese" } });
  fireEvent.click(screen.getByText("Änderungen speichern"));
  await screen.findByText("Änderungen gespeichert.");

  const put = calls.find(
    (call) => call.method === "PUT" && call.path === "/api/v1/recipes/3",
  );
  expect(put?.body).toMatchObject({ title: "Risotto alla Milanese" });
  expect(
    calls.some(
      (call) =>
        call.method === "DELETE" && call.path === "/api/v1/recipes/3/photos/11",
    ),
  ).toBe(true);
  expect(window.location.pathname).toBe("/rezepte/3");
});

test("edit mode deletes the recipe after confirmation", async () => {
  const calls = stubBackend((call) => {
    if (call.path === "/api/v1/recipes/3") return { body: RECIPE };
    return undefined;
  });
  renderPage(3);

  fireEvent.click(await screen.findByText("Rezept löschen"));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Rezept löschen?");

  fireEvent.click(screen.getByText("Löschen"));
  await screen.findByText("Rezept gelöscht.");

  expect(
    calls.some(
      (call) => call.method === "DELETE" && call.path === "/api/v1/recipes/3",
    ),
  ).toBe(true);
  expect(window.location.pathname).toBe("/rezepte");
});

test("a missing recipe shows the empty state", async () => {
  stubBackend((call) =>
    call.path === "/api/v1/recipes/3"
      ? { status: 404, body: { error: "gibt es nicht" } }
      : undefined,
  );
  renderPage(3);

  expect(await screen.findByText("Rezept nicht gefunden")).toBeInTheDocument();
});

test("a recipe that fails to load shows the error", async () => {
  stubBackend((call) =>
    call.path === "/api/v1/recipes/3"
      ? { status: 500, body: { error: "Datenbank weg." } }
      : undefined,
  );
  renderPage(3);

  expect(
    await screen.findByText("Das Rezept konnte nicht geladen werden"),
  ).toBeInTheDocument();
  expect(screen.getByText("Datenbank weg.")).toBeInTheDocument();
});

test("a photo that cannot be processed is reported", async () => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.reject(new Error("kaputtes Bild"))),
  );
  stubBackend(() => undefined);
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Foto auswählen"), {
    target: {
      files: [new File(["fake"], "kuchen.heic", { type: "image/heic" })],
    },
  });

  expect(
    await screen.findByText("Ein Foto konnte nicht verarbeitet werden."),
  ).toBeInTheDocument();
});

test("an import answer without a draft says that no recipe was found", async () => {
  stubBackend((call) =>
    call.path === "/api/v1/import/url" ? { body: {} } : undefined,
  );
  renderPage();

  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://example.com/leer" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));

  expect(
    await screen.findByText("Auf der Seite wurde kein Rezept gefunden."),
  ).toBeInTheDocument();
  expect(screen.getByText("Nochmal versuchen")).toBeInTheDocument();
  expect(screen.queryByLabelText("Titel")).not.toBeInTheDocument();
});

test("ingredient and step rows can be moved and removed", async () => {
  stubBackend(() => undefined);
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  // A comma in the tag input adds the tag too.
  fireEvent.change(screen.getByLabelText("Tag hinzufügen"), {
    target: { value: "Vegetarisch," },
  });
  expect(
    screen.getByRole("button", { name: "Vegetarisch" }),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Name der Zutat 1"), {
    target: { value: "A" },
  });
  fireEvent.change(screen.getByLabelText("Name der Zutat 2"), {
    target: { value: "B" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Zutat 2 nach oben" }));
  expect(screen.getByLabelText("Name der Zutat 1")).toHaveValue("B");

  fireEvent.click(screen.getByRole("button", { name: "Schritt 2 nach oben" }));
  fireEvent.click(screen.getByRole("button", { name: "Zutat 2 entfernen" }));
  fireEvent.click(screen.getByRole("button", { name: "Schritt 1 entfernen" }));

  expect(screen.getAllByLabelText(/^Name der Zutat/)).toHaveLength(2);
  expect(screen.getAllByLabelText(/^Schritt \d+$/)).toHaveLength(1);
});

test("imported photos that fail on the server are counted in a notice", async () => {
  // (#5) The answer carries photo_failures: the form says so and stays put.
  const draft: RecipeInput = {
    title: "Rotkohl",
    description: "",
    source_url: "https://example.com/rotkohl",
    translated: true,
    cuisine: "",
    servings: 4,
    prep_min: 0,
    cook_min: 0,
    total_min: 0,
    seasons: [],
    tags: [],
    ingredients: [
      { amount: 1, unit: "kg", name: "Rotkohl", note: "", section: "Vorrat" },
    ],
    steps: [],
    image_urls: [
      "https://img.example/1.jpg",
      "https://img.example/2.jpg",
      "https://img.example/3.jpg",
    ],
  };
  const calls = stubBackend((call) => {
    if (call.path === "/api/v1/import/url") return { body: { draft } };
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return { body: { id: 8, photo_failures: 2 } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://example.com/rotkohl" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));
  fireEvent.click(await screen.findByText("Rezept speichern"));

  expect(
    await screen.findByText("2 von 3 Fotos liessen sich nicht laden."),
  ).toBeInTheDocument();
  expect(window.location.pathname).toBe("/neu");
  // The recipe really was saved (the notice is not the save's error).
  expect(
    calls.some(
      (call) => call.method === "POST" && call.path === "/api/v1/recipes",
    ),
  ).toBe(true);
});

test("a retry after a failed photo upload updates the recipe and re-uploads only the failed photo", async () => {
  // (#11) The first save creates the recipe; the retry is an update of the same
  // id and uploads the one photo that failed, not both again.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback: BlobCallback) =>
      callback(new Blob(["jpeg"], { type: "image/jpeg" })),
  );
  Object.assign(URL, {
    createObjectURL: () => "blob:vorschau",
    revokeObjectURL: () => undefined,
  });
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.resolve({ width: 100, height: 50, close: vi.fn() })),
  );

  let uploads = 0;
  const calls = stubBackend((call) => {
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return { body: { id: 7 } };
    }
    if (call.method === "PUT" && call.path === "/api/v1/recipes/7") {
      return { body: { id: 7 } };
    }
    if (call.method === "POST" && call.path === "/api/v1/recipes/7/photos") {
      uploads += 1;
      return uploads === 1
        ? { status: 400, body: { error: "Das Foto ist zu gross." } }
        : { body: { id: 12 } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Kuchen" },
  });
  fireEvent.change(screen.getByLabelText("Foto auswählen"), {
    target: {
      files: [new File(["fake"], "kuchen.jpg", { type: "image/jpeg" })],
    },
  });
  await screen.findByRole("img", { name: "Neues Foto" });
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Das Foto ist zu gross.");

  // The form stays editable; the retry saves the changes against recipe 7.
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Kuchen mit Rahm" },
  });
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Rezept gespeichert.");

  const creates = calls.filter(
    (call) => call.method === "POST" && call.path === "/api/v1/recipes",
  );
  const updates = calls.filter(
    (call) => call.method === "PUT" && call.path === "/api/v1/recipes/7",
  );
  expect(creates).toHaveLength(1);
  expect(updates).toHaveLength(1);
  expect((updates[0].body as RecipeInput).title).toBe("Kuchen mit Rahm");
  expect(
    calls.filter(
      (call) =>
        call.method === "POST" && call.path === "/api/v1/recipes/7/photos",
    ),
  ).toHaveLength(2); // the failed one again, and no second upload of it in one go
  expect(window.location.pathname).toBe("/rezepte/7");
});

test("Enter in a text field is prevented, the save button is not", async () => {
  // (#18)
  const calls = stubBackend((call) =>
    call.method === "POST" && call.path === "/api/v1/recipes"
      ? { body: { id: 7 } }
      : undefined,
  );
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Suppe" },
  });
  // fireEvent reports whether the default (the implicit submit) survived.
  const wentThrough = fireEvent.keyDown(screen.getByLabelText("Titel"), {
    key: "Enter",
  });
  expect(wentThrough).toBe(false);
  expect(
    calls.some(
      (call) => call.method === "POST" && call.path === "/api/v1/recipes",
    ),
  ).toBe(false);

  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Rezept gespeichert.");
  expect(calls.filter((call) => call.path === "/api/v1/recipes")).toHaveLength(
    1,
  );
});

test("an unconfirmed tag is saved with the recipe", async () => {
  // (#20)
  const calls = stubBackend((call) =>
    call.method === "POST" && call.path === "/api/v1/recipes"
      ? { body: { id: 7 } }
      : undefined,
  );
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Suppe" },
  });
  fireEvent.change(screen.getByLabelText("Tag hinzufügen"), {
    target: { value: "schnell" },
  });
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Rezept gespeichert.");

  const post = calls.find(
    (call) => call.method === "POST" && call.path === "/api/v1/recipes",
  );
  expect((post?.body as RecipeInput | undefined)?.tags).toEqual(["schnell"]);
});

test("Trotzdem speichern sends the form's current state, not the captured one", async () => {
  // (#19)
  let posts = 0;
  const calls = stubBackend((call) => {
    if (call.method === "POST" && call.path.startsWith("/api/v1/recipes")) {
      posts += 1;
      if (posts === 1) {
        return {
          status: 409,
          body: { similar: [{ id: 3, title: "Apfelwähe" }] },
        };
      }
      return { body: { id: 7 } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Apfelwähe" },
  });
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Ein Rezept mit diesem Titel gibt es schon:");

  // The form stays editable: the forced save carries what is in it now.
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Apfelwähe mit Rahm" },
  });
  fireEvent.click(screen.getByText("Trotzdem speichern"));
  await screen.findByText("Rezept gespeichert.");

  const forced = calls.filter(
    (call) => call.path === "/api/v1/recipes?force=1",
  );
  expect(forced).toHaveLength(1);
  expect((forced[0].body as RecipeInput).title).toBe("Apfelwähe mit Rahm");
});

test("a blocked save focuses the problem and a failed one the notice", async () => {
  // (#14)
  stubBackend((call) =>
    call.method === "POST" && call.path === "/api/v1/recipes"
      ? { status: 409, body: { error: "Titel schon vergeben" } }
      : undefined,
  );
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Bitte gib einen Titel ein.");
  expect(screen.getByLabelText("Titel")).toHaveFocus();

  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Suppe" },
  });
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Titel schon vergeben");
  // The notice carries the focus, so the keyboard reader lands on it.
  expect(document.activeElement).toHaveTextContent("Titel schon vergeben");
});

test("a retry does not replay photo deletes that already happened", async () => {
  // (#11) The delete runs once; the retry updates and re-uploads only the photo
  // that failed.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback: BlobCallback) =>
      callback(new Blob(["jpeg"], { type: "image/jpeg" })),
  );
  Object.assign(URL, {
    createObjectURL: () => "blob:vorschau",
    revokeObjectURL: () => undefined,
  });
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.resolve({ width: 100, height: 50, close: vi.fn() })),
  );

  let uploads = 0;
  const calls = stubBackend((call) => {
    if (call.method === "GET" && call.path === "/api/v1/recipes/3") {
      return { body: RECIPE };
    }
    if (call.method === "PUT" && call.path === "/api/v1/recipes/3") {
      return { body: RECIPE };
    }
    if (
      call.method === "DELETE" &&
      call.path === "/api/v1/recipes/3/photos/11"
    ) {
      return { status: 204 };
    }
    if (call.method === "POST" && call.path === "/api/v1/recipes/3/photos") {
      uploads += 1;
      return uploads === 1
        ? { status: 400, body: { error: "Das Foto ist zu gross." } }
        : { body: { id: 12 } };
    }
    return undefined;
  });
  renderPage(3);

  fireEvent.click(
    await screen.findByRole("button", { name: "Vorhandenes Foto entfernen" }),
  );
  fireEvent.change(screen.getByLabelText("Foto auswählen"), {
    target: {
      files: [new File(["fake"], "neu.jpg", { type: "image/jpeg" })],
    },
  });
  await screen.findByRole("img", { name: "Neues Foto" });
  fireEvent.click(screen.getByText("Änderungen speichern"));
  await screen.findByText("Das Foto ist zu gross.");

  fireEvent.click(screen.getByText("Änderungen speichern"));
  await screen.findByText("Änderungen gespeichert.");

  expect(
    calls.filter(
      (call) =>
        call.method === "DELETE" && call.path === "/api/v1/recipes/3/photos/11",
    ),
  ).toHaveLength(1);
  expect(
    calls.filter(
      (call) =>
        call.method === "POST" && call.path === "/api/v1/recipes/3/photos",
    ),
  ).toHaveLength(2);
});

test("an unparsable amount blocks the save and says so inline", async () => {
  // (#21)
  const calls = stubBackend((call) =>
    call.method === "POST" && call.path === "/api/v1/recipes"
      ? { body: { id: 7 } }
      : undefined,
  );
  renderPage();

  fireEvent.click(await screen.findByText("Von Hand"));
  fireEvent.change(screen.getByLabelText("Titel"), {
    target: { value: "Suppe" },
  });
  fireEvent.change(screen.getByLabelText("Menge der Zutat 1"), {
    target: { value: "ca. 200" },
  });
  expect(await screen.findByText(AMOUNT_PROBLEM)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Rezept speichern"));
  expect(calls.some((call) => call.method === "POST")).toBe(false);
  expect(screen.getByLabelText("Menge der Zutat 1")).toHaveFocus();

  // Parsed again: the hint goes and the save goes through.
  fireEvent.change(screen.getByLabelText("Menge der Zutat 1"), {
    target: { value: "200" },
  });
  expect(screen.queryByText(AMOUNT_PROBLEM)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Rezept gespeichert.");
});

test("a retry does not send the imported image_urls again", async () => {
  // (#1) The server appends image_urls on every save: a second round of them
  // would double the photos.
  const draft: RecipeInput = {
    title: "Rotkohl",
    description: "",
    source_url: "https://example.com/rotkohl",
    translated: false,
    cuisine: "",
    servings: 4,
    prep_min: 0,
    cook_min: 0,
    total_min: 0,
    seasons: [],
    tags: [],
    ingredients: [
      { amount: 1, unit: "kg", name: "Rotkohl", note: "", section: "Vorrat" },
    ],
    steps: [],
    image_urls: ["https://img.example/1.jpg", "https://img.example/2.jpg"],
  };
  const calls = stubBackend((call) => {
    if (call.path === "/api/v1/import/url") return { body: { draft } };
    if (call.method === "POST" && call.path === "/api/v1/recipes") {
      return { body: { id: 8, photo_failures: 1 } };
    }
    if (call.method === "PUT" && call.path === "/api/v1/recipes/8") {
      return { body: { id: 8 } };
    }
    return undefined;
  });
  renderPage();

  fireEvent.click(await screen.findByText("Aus dem Web"));
  fireEvent.change(screen.getByLabelText("Link zum Rezept"), {
    target: { value: "https://example.com/rotkohl" },
  });
  fireEvent.click(screen.getByText("Rezept holen"));
  fireEvent.click(await screen.findByText("Rezept speichern"));
  await screen.findByText("1 von 2 Fotos liessen sich nicht laden.");

  // The retry updates the recipe and downloads no photo again.
  fireEvent.click(screen.getByText("Rezept speichern"));
  await screen.findByText("Rezept gespeichert.");

  const create = calls.find(
    (call) => call.method === "POST" && call.path === "/api/v1/recipes",
  );
  const update = calls.find(
    (call) => call.method === "PUT" && call.path === "/api/v1/recipes/8",
  );
  expect((create?.body as RecipeInput | undefined)?.image_urls).toHaveLength(2);
  expect((update?.body as RecipeInput | undefined)?.image_urls).toEqual([]);
});
