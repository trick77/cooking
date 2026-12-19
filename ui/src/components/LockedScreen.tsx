// LockedScreen is what guests see on the features that need a session: the
// smiling pot, the title, the text and an "Anmelden" button.

import type { ReactElement } from "react";

import { useAuth } from "../app/auth";
import { Link } from "../app/routing";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { SmilingPot } from "./SmilingPot";

export interface LockedScreenProps {
  title: string;
  text: string;
}

export function LockedScreen({ title, text }: LockedScreenProps): ReactElement {
  const { login } = useAuth();
  return (
    <div className="screen">
      <div className="locked-state">
        <SmilingPot />
        <span className="lockbadge">
          <Icon name="lock" size={18} />
        </span>
        <h1 className="h-screen">{title}</h1>
        <p>{text}</p>
        <Button variant="primary" block onClick={login}>
          <Icon name="user" size={20} />
          Anmelden
        </Button>
        <p className="hint">Lesen, Suchen und Filtern geht auch ohne Konto.</p>
        <Link
          route={{ name: "library", query: "" }}
          className="btn ghost block"
        >
          Zu den Rezepten
        </Link>
      </div>
    </div>
  );
}
