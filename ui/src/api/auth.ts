// Session endpoints: who am I, sign in via Single Sign-on, sign out.

import { API_BASE, requestJSON, requestVoid } from "./http";
import type { Me } from "./types";

// getMe never fails on a missing session: guests get the 200
// {authenticated:false, import:false} from the backend.
export function getMe(): Promise<Me> {
  return requestJSON<Me>(
    `${API_BASE}/me`,
    "Anmeldung konnte nicht geladen werden.",
  );
}

// startLogin hands the browser to the SSO flow and back to `returnTo`
// (a path like "/rezepte/3").
export function startLogin(returnTo: string): void {
  window.location.assign(
    `${API_BASE}/auth/login?return_to=${encodeURIComponent(returnTo)}`,
  );
}

// logout ends the session (204).
export function logout(): Promise<void> {
  return requestVoid(
    `${API_BASE}/auth/logout`,
    "Abmelden hat nicht geklappt.",
    {
      method: "POST",
    },
  );
}
