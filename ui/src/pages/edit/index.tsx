// Placeholder for the new/edit form (filled in by a later unit).
// /neu renders it without id, /rezepte/:id/bearbeiten with one.

import { PageHeader } from "../../components/PageHeader";

export function EditPage({ id }: { id?: number }) {
  return (
    <PageHeader
      title={id === undefined ? "Neues Rezept" : "Rezept bearbeiten"}
      key={id}
    />
  );
}
