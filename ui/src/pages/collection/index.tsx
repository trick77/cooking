// A collection page: name and recipes of one collection ("Sammlung"). Unknown
// ids get their own EmptyState; logged-in users can rename and delete.

import { useCallback, useEffect, useState } from "react";

import {
  deleteCollection,
  listCollections,
  renameCollection,
} from "../../api/collections";
import { getRecipes } from "../../api/recipes";
import type { Collection, RecipeCard } from "../../api/types";
import { useAuth } from "../../app/auth";
import { useCollections } from "../../app/collections";
import { Link, navigate } from "../../app/routing";
import { MoreButton } from "../../app/Shell";
import { useToast } from "../../app/toast";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { PageHeader } from "../../components/PageHeader";
import { RecipeCard as RecipeCardView } from "../../components/RecipeCard";
import { Sheet } from "../../components/Sheet";
import { Spinner } from "../../components/Spinner";

type SheetView = "rename" | "delete" | null;

// One load's answer, keyed by the request it came from: a stale key means the
// page is loading again (a new id, or a retry).
interface Loaded {
  key: string;
  collection: Collection | null;
  recipes: RecipeCard[];
  error: string | null;
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

export function CollectionPage({ id }: { id: number }) {
  const { me } = useAuth();
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reload, setReload] = useState(0);
  const [view, setView] = useState<SheetView>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const key = `${id}#${reload}`;
    let cancelled = false;
    Promise.all([listCollections(), getRecipes({ collection: id })])
      .then(([collections, list]) => {
        if (cancelled) return;
        setLoaded({
          key,
          collection: collections.find((entry) => entry.id === id) ?? null,
          recipes: list,
          error: null,
        });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setLoaded({
          key,
          collection: null,
          recipes: [],
          error: message(cause, "Die Sammlung konnte nicht geladen werden."),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  const retry = useCallback(() => setReload((n) => n + 1), []);
  const { reload: reloadCollections } = useCollections();

  const rename = useCallback(() => {
    const trimmed = name.trim();
    if (trimmed === "" || saving) return;
    setSaving(true);
    renameCollection(id, trimmed)
      .then((updated) => {
        setSaving(false);
        setLoaded((prev) =>
          prev === null ? prev : { ...prev, collection: updated },
        );
        setView(null);
        reloadCollections();
        toast.show("Sammlung umbenannt");
      })
      .catch((cause: unknown) => {
        setSaving(false);
        toast.show(
          message(cause, "Die Sammlung konnte nicht umbenannt werden."),
        );
      });
  }, [id, name, saving, toast, reloadCollections]);

  const remove = useCallback(() => {
    if (saving) return;
    setSaving(true);
    deleteCollection(id)
      .then(() => {
        setSaving(false);
        reloadCollections();
        toast.show("Sammlung gelöscht");
        navigate({ name: "library", query: "" });
      })
      .catch((cause: unknown) => {
        setSaving(false);
        toast.show(
          message(cause, "Die Sammlung konnte nicht gelöscht werden."),
        );
      });
  }, [id, saving, toast, reloadCollections]);

  const close = useCallback(() => setView(null), []);

  const data =
    loaded !== null && loaded.key === `${id}#${reload}` ? loaded : null;

  if (data === null) {
    return (
      <div className="screen">
        <Spinner />
      </div>
    );
  }

  if (data.error !== null) {
    return (
      <div className="screen">
        <EmptyState
          title="Da ist etwas schiefgelaufen"
          actions={
            <Button variant="primary" onClick={retry}>
              Nochmal versuchen
            </Button>
          }
        >
          {data.error}
        </EmptyState>
      </div>
    );
  }

  const collection = data.collection;
  if (collection === null) {
    return (
      <div className="screen">
        <EmptyState
          title="Sammlung nicht gefunden"
          actions={
            <Link
              route={{ name: "library", query: "" }}
              className="btn primary"
            >
              Zu den Rezepten
            </Link>
          }
        >
          Diese Sammlung gibt es nicht (mehr).
        </EmptyState>
      </div>
    );
  }

  const recipes = data.recipes;
  return (
    <PageHeader
      title={collection.name}
      back={{ name: "library", query: "" }}
      right={<MoreButton />}
    >
      {me?.authenticated === true ? (
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              setName(collection.name);
              setView("rename");
            }}
          >
            <Icon name="edit" size={18} />
            Umbenennen
          </Button>
          <Button variant="danger" onClick={() => setView("delete")}>
            <Icon name="trash" size={18} />
            Löschen
          </Button>
        </div>
      ) : null}
      {recipes.length === 0 ? (
        <EmptyState title="Noch keine Rezepte in dieser Sammlung">
          Öffne ein Rezept und tippe dort auf «In Sammlung», um es hierher zu
          legen.
        </EmptyState>
      ) : (
        <div className="cardgrid">
          {recipes.map((card) => (
            <RecipeCardView key={card.id} card={card} />
          ))}
        </div>
      )}

      <Sheet
        open={view === "rename"}
        onClose={close}
        title="Sammlung umbenennen"
      >
        <input
          className="input"
          type="text"
          value={name}
          placeholder="Name der Sammlung"
          aria-label="Name"
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          variant="primary"
          block
          disabled={name.trim() === "" || saving}
          onClick={rename}
        >
          Speichern
        </Button>
      </Sheet>

      <Sheet open={view === "delete"} onClose={close} title="Sammlung löschen">
        <p className="lead">
          Möchtest du «{collection.name}» wirklich löschen? Die Rezepte selbst
          bleiben erhalten.
        </p>
        <Button block onClick={close}>
          Abbrechen
        </Button>
        <Button variant="danger" block disabled={saving} onClick={remove}>
          Löschen
        </Button>
      </Sheet>
    </PageHeader>
  );
}
