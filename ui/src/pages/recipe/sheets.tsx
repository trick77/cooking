// The two sheets of the recipe detail: "Heute gekocht" (optional note, logged
// in) and "Sammlung" (toggle the recipe in/out of the collections).

import { useEffect, useState } from "react";
import type { ReactElement } from "react";

import { listCollections } from "../../api/collections";
import type { Collection, Recipe } from "../../api/types";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Spinner } from "../../components/Spinner";

const NOTE_CHIPS = [
  "War perfekt",
  "Weniger Salz",
  "Mehr Sauce",
  "Länger garen",
  "Doppelte Menge",
];

export interface CookedSheetProps {
  title: string;
  onLogged: (note: string) => void;
}

export function CookedSheet({
  title,
  onLogged,
}: CookedSheetProps): ReactElement {
  const [note, setNote] = useState("");

  return (
    <>
      <p className="lead">
        <b>{title}</b> – wie war's? Eine Notiz hilft dir beim nächsten Mal.
      </p>
      <textarea
        className="input"
        rows={3}
        aria-label="Notiz"
        placeholder="z. B. nächstes Mal weniger Salz"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="wrapchips my-3">
        {NOTE_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            className="chip sm"
            onClick={() =>
              setNote((current) =>
                current === "" ? chip : `${current}, ${chip}`,
              )
            }
          >
            {chip}
          </button>
        ))}
      </div>
      <Button variant="primary" block onClick={() => onLogged(note.trim())}>
        <Icon name="check" size={20} />
        Eintragen
      </Button>
    </>
  );
}

export interface CollectionsSheetProps {
  recipe: Recipe;
  onToggle: (collection: Collection, add: boolean) => void;
}

export function CollectionsSheet({
  recipe,
  onToggle,
}: CollectionsSheetProps): ReactElement {
  const [collections, setCollections] = useState<Collection[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listCollections()
      .then((list) => {
        if (!cancelled) setCollections(list);
      })
      .catch(() => {
        if (!cancelled) setCollections([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (collections === null)
    return <Spinner label="Sammlungen werden geladen" />;

  const memberIds = new Set(recipe.collections.map((entry) => entry.id));

  return (
    <>
      <div className="optlist">
        {collections.map((collection) => {
          const on = memberIds.has(collection.id);
          return (
            <button
              key={collection.id}
              type="button"
              className={on ? "opt on" : "opt"}
              aria-pressed={on}
              onClick={() => onToggle(collection, !on)}
            >
              <span>
                <Icon name="folder" size={18} />
                {collection.name}
              </span>
              <i className="cbox">
                <Icon name="check" size={14} />
              </i>
            </button>
          );
        })}
      </div>
      {collections.length === 0 ? (
        <p className="muted">Noch keine Sammlungen.</p>
      ) : null}
    </>
  );
}
