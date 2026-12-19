// messageOf reads the German text out of an API error (the server sends one)
// and falls back to the Error message or a generic sentence.

export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Das hat nicht geklappt. Bitte versuch es noch einmal.";
}
