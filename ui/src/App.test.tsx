import { render, screen } from "@testing-library/react";

import { App } from "./App";

test("renders the wordmark in the header", () => {
  render(<App />);
  expect(screen.getByRole("banner")).toHaveTextContent("Cooking");
  expect(screen.getByRole("main")).toBeInTheDocument();
});
