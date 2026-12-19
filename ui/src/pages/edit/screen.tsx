// AddScreen is the shared opening of the add/edit screens, the mock's
// addHead: a back button in the top bar, the title and an optional sub line.

import type { ReactElement, ReactNode } from "react";

import { Icon } from "../../components/Icon";

export interface AddScreenProps {
  title: string;
  sub?: string;
  onBack: () => void;
  children: ReactNode;
}

export function AddScreen({
  title,
  sub,
  onBack,
  children,
}: AddScreenProps): ReactElement {
  return (
    <div className="screen add">
      <header className="topbar left">
        <button
          type="button"
          className="iconbtn"
          aria-label="Zurück"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <div>
          <h1 className="screen-title sm">{title}</h1>
          {sub === undefined ? null : <p className="sec-sub">{sub}</p>}
        </div>
      </header>
      {children}
    </div>
  );
}
