// PageHeader is the standard page opening, the mock's page topbars: the
// screen title (and an optional sub line) sit in the .topbar row itself,
// beside the back link (stack pages, `.screen-title sm`) or the right slot (tab
// pages). The component owns the .screen padding.

import type { ReactElement, ReactNode } from "react";

import { Link } from "../app/routing";
import type { Route } from "../app/routing";
import { Icon } from "./Icon";

export interface PageHeaderProps {
  title: string;
  /** Small line under the title (in the top bar). */
  sub?: string;
  /** Route to go back to; renders the back arrow button. */
  back?: Route;
  /** Right side of the top bar (MoreButton, actions). */
  right?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({
  title,
  sub,
  back,
  right,
  children,
}: PageHeaderProps): ReactElement {
  return (
    <div className="screen">
      <header className={back === undefined ? "topbar" : "topbar left"}>
        {back === undefined ? null : (
          <Link route={back} className="iconbtn" aria-label="Zurück">
            <Icon name="back" />
          </Link>
        )}
        <div>
          <h1
            className={back === undefined ? "screen-title" : "screen-title sm"}
          >
            {title}
          </h1>
          {sub === undefined ? null : <p className="sec-sub">{sub}</p>}
        </div>
        {right === undefined ? null : (
          <div className="topbar-r push">{right}</div>
        )}
      </header>
      {children}
    </div>
  );
}
