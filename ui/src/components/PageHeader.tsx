// PageHeader is the standard page opening: optional back link and right slot in
// a .topbar, the screen title, and the page's own content as children (the
// component owns the .screen padding).

import type { ReactElement, ReactNode } from "react";

import { Link } from "../app/routing";
import type { Route } from "../app/routing";
import { Icon } from "./Icon";

export interface PageHeaderProps {
  title: string;
  /** Route to go back to; renders the back arrow button. */
  back?: Route;
  /** Right side of the top bar (MoreButton, actions). */
  right?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({
  title,
  back,
  right,
  children,
}: PageHeaderProps): ReactElement {
  return (
    <div className="screen">
      {back === undefined && right === undefined ? null : (
        <div className="topbar">
          <div className="topbar-r">
            {back === undefined ? null : (
              <Link route={back} className="iconbtn" aria-label="Zurück">
                <Icon name="back" />
              </Link>
            )}
          </div>
          <div className="topbar-r">{right}</div>
        </div>
      )}
      <h1 className="h-screen">{title}</h1>
      {children}
    </div>
  );
}
