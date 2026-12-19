// Stars: read-only display and the interactive rating buttons.

import { fireEvent, render, screen } from "@testing-library/react";

import { Stars } from "./Stars";

test("interactive stars call onChange with the picked value", () => {
  const onChange = vi.fn();
  render(<Stars value={2} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "4 von 5 Sternen" }));
  expect(onChange).toHaveBeenCalledWith(4);
});

test("interactive stars highlight up to the current value", () => {
  render(<Stars value={3} onChange={() => {}} />);
  const lit = screen
    .getAllByRole("button")
    .filter((b) => b.className.includes("on"));
  expect(lit).toHaveLength(3);
});

test("read-only stars show the rating and 'unbewertet'", () => {
  const { rerender } = render(<Stars value={3} />);
  expect(screen.getByLabelText("3 von 5 Sternen")).toBeInTheDocument();
  rerender(<Stars value={null} />);
  expect(screen.getByText("unbewertet")).toBeInTheDocument();
});
