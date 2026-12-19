// LockedScreen is what guests see on the features that need a session: the
// smiling pot, the title, the text and an "Anmelden" button. Its phone header
// carries the MoreButton like every tab page (login, theme and
// "Zum Home-Bildschirm" stay reachable).

import type { ReactElement } from "react";

import { useAuth } from "../app/auth";
import { Link } from "../app/routing";
import { MoreButton } from "../app/Shell";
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
      <div className="topbar only-phone">
        <div />
        <MoreButton />
      </div>
      <div className="locked-state">
        <SmilingPot />
        <span className="lockbadge">
          <Icon name="lock" size={18} />
        </span>
        <h1 className="screen-title">{title}</h1>
        <p>{text}</p>
        <Button variant="primary" block onClick={login}>
          <Icon name="user" size={20} />
          Anmelden
        </Button>
        <p className="hint">Lesen, Suchen und Filtern geht auch ohne Konto.</p>
        <Link
          route={{ name: "library", query: "" }}
          className="btn ghost btnblock"
        >
          Zu den Rezepten
        </Link>
      </div>
    </div>
  );
}
