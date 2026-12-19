// Sheet closes on Escape and on a backdrop click, and stays open otherwise.

import { fireEvent, render, screen } from "@testing-library/react";

import { Sheet } from "./Sheet";

test("Escape and a backdrop click close the sheet", () => {
  const onClose = vi.fn();
  const { container } = render(
    <Sheet open onClose={onClose} title="Mehr">
      <p>Inhalt</p>
    </Sheet>,
  );

  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);

  // A click inside the sheet must not close it.
  fireEvent.click(screen.getByText("Inhalt"));
  expect(onClose).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "Schliessen" }));
  expect(onClose).toHaveBeenCalledTimes(2);

  const backdrop = container.querySelector(".backdrop");
  expect(backdrop).not.toBeNull();
  fireEvent.click(backdrop!);
  expect(onClose).toHaveBeenCalledTimes(3);
});

test("a closed sheet renders nothing", () => {
  render(
    <Sheet open={false} onClose={() => {}} title="Mehr">
      <p>Inhalt</p>
    </Sheet>,
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("a sheet without a title has no close button", () => {
  render(
    <Sheet open onClose={() => {}}>
      <p>Inhalt</p>
    </Sheet>,
  );
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Schliessen" }),
  ).not.toBeInTheDocument();
});
