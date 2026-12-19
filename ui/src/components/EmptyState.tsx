// EmptyState is the mock's .empty block: heading, muted text, optional actions.

import type { ReactElement, ReactNode } from "react";

export interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}

export function EmptyState({
  title,
  children,
  actions,
}: EmptyStateProps): ReactElement {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children === undefined ? null : <p>{children}</p>}
      {actions === undefined ? null : (
        <div className="empty-actions">{actions}</div>
      )}
    </div>
  );
}
