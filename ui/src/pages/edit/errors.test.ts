// messageOf: the server's German text, an Error message, or a fallback.

import { messageOf } from "./errors";

test("messageOf reads the error message", () => {
  expect(messageOf(new Error("Puh, das war knapp."))).toBe(
    "Puh, das war knapp.",
  );
});

test("messageOf falls back for anything else", () => {
  expect(messageOf("kaputt")).toBe(
    "Das hat nicht geklappt. Bitte versuch es noch einmal.",
  );
});
