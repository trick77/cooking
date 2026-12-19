// The shared collection list: every screen reads the same one, and reload()
// refetches it after a mutation (the sidebar used to keep its own, stale copy).

import { render, screen, waitFor } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { useEffect } from "react";

import type { Collection } from "../api/types";

import { AuthProvider } from "./auth";
import { CollectionsProvider, useCollections } from "./collections";
import { ToastProvider } from "./toast";

let loads = 0;

function Probe(): React.ReactElement {
  const { collections, reload } = useCollections();
  useEffect(() => {
    loads += 1;
  }, [collections]);
  return (
    <div>
      <span data-testid="names">
        {collections.map((collection: Collection) => collection.name).join(",")}
      </span>
      <button type="button" onClick={reload}>
        Neu laden
      </button>
    </div>
  );
}

function stubFetch(body: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("reload() refetches the list for every reader", async () => {
  stubFetch({ collections: [{ id: 1, name: "Alt", count: 0 }] });
  render(
    <ToastProvider>
      <AuthProvider>
        <CollectionsProvider>
          <Probe />
        </CollectionsProvider>
      </AuthProvider>
    </ToastProvider>,
  );
  expect(await screen.findByText("Alt")).toBeInTheDocument();

  stubFetch({ collections: [{ id: 2, name: "Neu", count: 1 }] });
  fireEvent.click(screen.getByText("Neu laden"));
  await waitFor(() =>
    expect(screen.getByTestId("names")).toHaveTextContent("Neu"),
  );
  expect(loads).toBeGreaterThanOrEqual(2);
});
