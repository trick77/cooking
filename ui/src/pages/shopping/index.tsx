// The shopping list page: the recipes on it with their servings, the merged
// items grouped by department, ticking off, own entries, sharing as text and
// clearing. Guests get the locked screen and no request goes out at all.

import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactElement } from "react";

import { ApiError, AuthRequiredError } from "../../api/http";
import {
  addShoppingItem,
  clearShopping,
  getShopping,
  removeShoppingItem,
  removeShoppingRecipe,
  setShoppingChecked,
  setShoppingServings,
} from "../../api/shopping";
import type { Shopping, ShoppingItem, ShoppingRecipe } from "../../api/types";
import { useAuth } from "../../app/auth";
import { Link } from "../../app/routing";
import { MoreButton } from "../../app/Shell";
import { useToast } from "../../app/toast";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { LockedScreen } from "../../components/LockedScreen";
import { PageHeader } from "../../components/PageHeader";
import { Sheet } from "../../components/Sheet";
import { Spinner } from "../../components/Spinner";
import { formatAmount } from "../../components/format";
import { shoppingText } from "./text";

const EMPTY: Shopping = { recipes: [], sections: [] };

function clone(shopping: Shopping): Shopping {
  return {
    recipes: shopping.recipes.map((recipe) => ({ ...recipe })),
    sections: shopping.sections.map((section) => ({
      name: section.name,
      items: section.items.map((item) => ({ ...item })),
    })),
  };
}

// untickedFirst sorts the checked items to the end of their section (stable,
// so ticking never reorders the rest).
function untickedFirst(items: ShoppingItem[]): ShoppingItem[] {
  return [...items].sort((a, b) => Number(a.checked) - Number(b.checked));
}

// amountLabel is the "500 g" cell; own entries and amountless lines are empty.
function amountLabel(item: ShoppingItem): string {
  if (item.amount === null) return "";
  const amount = formatAmount(item.amount);
  return item.unit === "" ? amount : `${amount} ${item.unit}`;
}

// withChecked returns the list with one item ticked or unticked.
function withChecked(
  shopping: Shopping,
  key: string,
  checked: boolean,
): Shopping {
  const next = clone(shopping);
  for (const section of next.sections) {
    for (const item of section.items) {
      if (item.key === key) item.checked = checked;
    }
  }
  return next;
}

// reportError shows the API's German message; a lost session refreshes /me so
// the locked screen takes over.
function reportError(
  error: unknown,
  refresh: () => Promise<void>,
  show: (text: string) => void,
): void {
  if (error instanceof AuthRequiredError) {
    void refresh();
    return;
  }
  show(error instanceof ApiError ? error.message : "Etwas ist schiefgelaufen.");
}

interface ItemRowProps {
  item: ShoppingItem;
  onToggle: (item: ShoppingItem) => void;
  onRemove: (item: ShoppingItem) => void;
}

function ItemRow({ item, onToggle, onRemove }: ItemRowProps): ReactElement {
  return (
    <li className={item.checked ? "ing on" : "ing"}>
      <label className="flex min-h-11 grow cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="sr-only"
          checked={item.checked}
          onChange={() => onToggle(item)}
        />
        <span className="box">
          <Icon name="check" size={16} />
        </span>
        <span className="amt">{amountLabel(item)}</span>
        <span className="txt">{item.name}</span>
      </label>
      {item.custom_id === undefined ? null : (
        <button
          type="button"
          className="rm"
          aria-label={`${item.name} entfernen`}
          onClick={() => onRemove(item)}
        >
          <Icon name="x" size={18} />
        </button>
      )}
    </li>
  );
}

interface RecipeRowProps {
  recipe: ShoppingRecipe;
  onServings: (recipe: ShoppingRecipe, delta: number) => void;
  onRemove: (recipe: ShoppingRecipe) => void;
}

function RecipeRow({
  recipe,
  onServings,
  onRemove,
}: RecipeRowProps): ReactElement {
  return (
    <div className="srec">
      <Link route={{ name: "recipe", id: recipe.id }} className="rtxt">
        <b>{recipe.title}</b>
        <span>
          {recipe.servings} {recipe.servings === 1 ? "Portion" : "Portionen"}
        </span>
      </Link>
      <div className="ministep">
        <button
          type="button"
          aria-label="Portionen verringern"
          disabled={recipe.servings <= 1}
          onClick={() => onServings(recipe, -1)}
        >
          <Icon name="minus" size={18} />
        </button>
        <b>{recipe.servings}</b>
        <button
          type="button"
          aria-label="Portionen erhöhen"
          onClick={() => onServings(recipe, 1)}
        >
          <Icon name="plus" size={18} />
        </button>
      </div>
      <button
        type="button"
        className="rm"
        aria-label="Rezept von der Liste entfernen"
        onClick={() => onRemove(recipe)}
      >
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}

export function ShoppingPage(): ReactElement {
  const { me, refresh } = useAuth();
  const { show } = useToast();
  const [shopping, setShopping] = useState<Shopping | null>(null);
  // seq numbers the mutations: a late answer must not overwrite a newer one.
  const seq = useRef(0);
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState(false);
  const authed = me?.authenticated === true;

  useEffect(() => {
    // Guests never see the list, so no request goes out for them.
    if (!authed) return;
    let cancelled = false;
    getShopping()
      .then((next) => {
        if (!cancelled) setShopping(next);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setShopping(EMPTY);
        reportError(error, refresh, show);
      });
    return () => {
      cancelled = true;
    };
  }, [authed, refresh, show]);

  // me is still loading: nothing to render yet.
  if (me === null || (authed && shopping === null)) {
    return (
      <PageHeader title="Einkauf" right={<MoreButton />}>
        <Spinner label="Einkaufsliste wird geladen" />
      </PageHeader>
    );
  }
  if (!authed) {
    return (
      <LockedScreen
        title="Einkaufsliste"
        text="Die Einkaufsliste gibt es nur mit Login. Melde dich an, dann sammelst du die Zutaten deiner Rezepte und hakst sie beim Einkaufen ab."
      />
    );
  }

  const list = shopping ?? EMPTY;
  const total = list.sections.reduce((sum, s) => sum + s.items.length, 0);
  const done = list.sections.reduce(
    (sum, s) => sum + s.items.filter((item) => item.checked).length,
    0,
  );

  // mutate replaces the state with the answer; `optimistic` (the ticked list)
  // is shown right away. Quick ticks race: only the newest answer may replace
  // the list (request counter), and a failure rolls back only the one item it
  // was about, never the whole stale snapshot.
  const mutate = (
    call: Promise<Shopping>,
    optimistic?: Shopping,
    revertItem?: (current: Shopping | null) => Shopping | null,
  ): void => {
    const mine = ++seq.current;
    if (optimistic !== undefined) setShopping(optimistic);
    call
      .then((next) => {
        if (mine === seq.current) setShopping(next);
      })
      .catch((error: unknown) => {
        if (mine === seq.current && revertItem !== undefined) {
          setShopping(revertItem);
        }
        reportError(error, refresh, show);
      });
  };

  const toggleItem = (item: ShoppingItem): void => {
    mutate(
      setShoppingChecked(item.key, !item.checked),
      withChecked(list, item.key, !item.checked),
      (current) =>
        current === null ? null : withChecked(current, item.key, item.checked),
    );
  };

  const changeServings = (recipe: ShoppingRecipe, delta: number): void => {
    const servings = Math.max(1, recipe.servings + delta);
    if (servings === recipe.servings) return;
    mutate(setShoppingServings(recipe.id, servings));
  };

  const removeCustom = (item: ShoppingItem): void => {
    if (item.custom_id === undefined) return;
    mutate(removeShoppingItem(item.custom_id));
  };

  const submitDraft = (event: FormEvent): void => {
    event.preventDefault();
    const name = draft.trim();
    if (name === "") return;
    setDraft("");
    mutate(addShoppingItem(name));
  };

  // shareList hands the text to the system share sheet where there is one and
  // copies it otherwise; an aborted share is no error.
  const shareList = async (): Promise<void> => {
    const text = shoppingText(list);
    const nav = navigator as Navigator & {
      share?: (data: { title: string; text: string }) => Promise<void>;
    };
    if (typeof nav.share === "function") {
      try {
        await nav.share({ title: "Einkaufsliste", text });
      } catch (error: unknown) {
        if ((error as { name?: string } | null)?.name !== "AbortError") {
          show("Die Liste konnte nicht geteilt werden.");
        }
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      show("Liste kopiert");
    } catch {
      show("Die Liste konnte nicht kopiert werden.");
    }
  };

  const addRow = (
    <form className="search addrow" onSubmit={submitDraft}>
      <Icon name="plus" size={20} />
      <label className="sr-only" htmlFor="shop-add">
        Eigener Eintrag
      </label>
      <input
        id="shop-add"
        type="text"
        enterKeyHint="done"
        autoComplete="off"
        placeholder="Eigenes hinzufügen, z. B. Haferflocken"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button variant="primary" size="sm" type="submit">
        Hinzufügen
      </Button>
    </form>
  );

  const main = (
    <>
      {addRow}
      {total === 0 ? (
        <EmptyState
          title="Noch nichts auf der Liste"
          actions={
            <Link
              route={{ name: "library", query: "" }}
              className="btn primary"
            >
              Rezepte ansehen
            </Link>
          }
        >
          Öffne ein Rezept, wähle die Portionen und tippe auf «Zur
          Einkaufsliste».
        </EmptyState>
      ) : (
        <>
          {list.sections.map((section) => (
            <section className="group" key={section.name}>
              <h3>
                {section.name}
                <small>{section.items.length}</small>
              </h3>
              <ul className="inglist">
                {untickedFirst(section.items).map((item) => (
                  <ItemRow
                    key={item.key}
                    item={item}
                    onToggle={toggleItem}
                    onRemove={removeCustom}
                  />
                ))}
              </ul>
            </section>
          ))}
          <Button variant="ghost" block onClick={() => setConfirming(true)}>
            <Icon name="trash" size={18} />
            Liste leeren
          </Button>
        </>
      )}
    </>
  );

  return (
    <PageHeader
      title="Einkauf"
      sub={total === 0 ? undefined : `${done} von ${total} erledigt`}
      right={
        <>
          {total === 0 ? null : (
            <Button size="sm" onClick={() => void shareList()}>
              <Icon name="share" size={18} />
              Teilen
            </Button>
          )}
          <MoreButton />
        </>
      }
    >
      {total === 0 ? null : (
        <div
          className="progress"
          role="progressbar"
          aria-label="Erledigte Einträge"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <i style={{ width: `${Math.round((done / total) * 100)}%` }} />
        </div>
      )}
      {list.recipes.length === 0 ? (
        main
      ) : (
        <div className="shop-cols md:grid-cols-[330px_minmax(0,1fr)] md:gap-[30px]">
          <aside className="shop-side">
            <h2 className="small">Für diese Rezepte</h2>
            <div className="shoprecipes">
              {list.recipes.map((recipe) => (
                <RecipeRow
                  key={recipe.id}
                  recipe={recipe}
                  onServings={changeServings}
                  onRemove={(target) => mutate(removeShoppingRecipe(target.id))}
                />
              ))}
            </div>
            {list.recipes.length > 1 ? (
              <p className="hint">
                Gleiche Zutaten aus mehreren Rezepten sind zusammengezählt.
              </p>
            ) : null}
          </aside>
          <div>{main}</div>
        </div>
      )}
      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Liste leeren"
      >
        <p className="lead">
          Die ganze Liste wird geleert: alle Einträge, die Rezepte darauf und
          alle Häkchen.
        </p>
        <div className="sheet-actions">
          <Button onClick={() => setConfirming(false)}>Abbrechen</Button>
          <Button
            variant="danger"
            className="mt-0"
            grow
            onClick={() => {
              setConfirming(false);
              mutate(clearShopping());
            }}
          >
            <Icon name="trash" size={18} />
            Liste leeren
          </Button>
        </div>
      </Sheet>
    </PageHeader>
  );
}
