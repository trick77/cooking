// Recipe detail: photo gallery, servings converter, rating, "Heute gekocht",
// the cook history, and the actions (cook, shopping list, share, collections,
// edit). Guests read everything except the cook history and write nothing.

import { Fragment, useState } from "react";

import {
  addRecipeToCollection,
  removeRecipeFromCollection,
} from "../../api/collections";
import { deleteCooked, logCooked, setRating } from "../../api/recipes";
import { setShoppingServings } from "../../api/shopping";
import type { Collection, Ingredient, Season } from "../../api/types";
import { useAuth } from "../../app/auth";
import { useCollections } from "../../app/collections";
import { backToLibrary, Link } from "../../app/routing";
import { useToast } from "../../app/toast";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Sheet } from "../../components/Sheet";
import { Stars } from "../../components/Stars";
import {
  formatCookedDate,
  formatMinutes,
  seasonLabel,
} from "../../components/format";
import { Gallery } from "./Gallery";
import { LoadFallback } from "./LoadFallback";
import { ServingsStepper } from "./ServingsStepper";
import { CookedSheet, CollectionsSheet } from "./sheets";
import { amountText } from "./scale";
import { messageOf, useRecipe } from "./useRecipe";

interface IngredientGroup {
  section: string;
  entries: { ingredient: Ingredient; index: number }[];
}

// EMPTY_CHECKED is the ticked-rows state of a recipe nothing was ticked in.
const EMPTY_CHECKED: ReadonlySet<number> = new Set();

// groupIngredients groups the ingredients by their section, in the order the
// sections first appear; without sections there is one unnamed group.
function groupIngredients(ingredients: Ingredient[]): IngredientGroup[] {
  const groups: IngredientGroup[] = [];
  const bySection = new Map<string, IngredientGroup>();
  ingredients.forEach((ingredient, index) => {
    let group = bySection.get(ingredient.section);
    if (group === undefined) {
      group = { section: ingredient.section, entries: [] };
      bySection.set(ingredient.section, group);
      groups.push(group);
    }
    group.entries.push({ ingredient, index });
  });
  return groups;
}

// seasonsText is the price tag's text: "Herbst und Winter"; an all-year recipe
// (no seasons) reads "Immer", as on its card.
function seasonsText(seasons: Season[]): string {
  if (seasons.length === 0) return "Immer";
  const labels = seasons.map(seasonLabel);
  const last = labels[labels.length - 1];
  const rest = labels.slice(0, -1).join(", ");
  return rest === "" ? last : `${rest} und ${last}`;
}

// shareRecipe uses the Web Share API when the browser has it and falls back to
// copying the link ("Link kopiert"); an aborted share is not an error.
async function shareRecipe(title: string, url: string): Promise<string | null> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url });
      return null;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return null;
    }
  }
  const clipboard = navigator.clipboard;
  if (typeof clipboard?.writeText !== "function") return null;
  try {
    await clipboard.writeText(url);
    return "Link kopiert";
  } catch {
    return "Der Link konnte nicht kopiert werden.";
  }
}

export function RecipePage({ id }: { id: number }) {
  const { me, login } = useAuth();
  const toast = useToast();
  const { reload: reloadCollections } = useCollections();
  const authed = me?.authenticated ?? false;

  const { recipe, status, error, reload } = useRecipe(id);
  const [chosenFor, setChosenFor] = useState<{
    id: number;
    value: number;
  } | null>(null);
  const [checkedFor, setCheckedFor] = useState<{
    id: number;
    set: ReadonlySet<number>;
  } | null>(null);
  const [sheet, setSheet] = useState<"cooked" | "collections" | null>(null);

  // write runs a mutation and re-fetches the recipe, so rating, "zuletzt
  // gekocht" and the count are always what the server says.
  const write = async (action: () => Promise<unknown>): Promise<void> => {
    try {
      await action();
    } catch (err) {
      toast.show(messageOf(err));
      return;
    }
    await reload();
  };

  if (status !== "ready" || recipe === null) {
    return (
      <LoadFallback
        status={status}
        error={error}
        onRetry={() => void reload()}
      />
    );
  }

  // The converter and the ticked rows belong to one recipe only.
  const chosen =
    chosenFor !== null && chosenFor.id === id
      ? chosenFor.value
      : recipe.servings;
  const checked =
    checkedFor !== null && checkedFor.id === id
      ? checkedFor.set
      : EMPTY_CHECKED;
  const factor = recipe.servings > 0 ? chosen / recipe.servings : 1;
  const groups = groupIngredients(recipe.ingredients);

  const toggleChecked = (index: number): void => {
    const next = new Set(checked);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setCheckedFor({ id, set: next });
  };

  const onRate = (value: number): void => {
    const next = recipe.rating === value ? null : value;
    void write(() => setRating(id, next));
  };

  const onShare = (): void => {
    void shareRecipe(
      recipe.title,
      `${window.location.origin}/rezepte/${recipe.id}`,
    ).then((message) => {
      if (message !== null) toast.show(message);
    });
  };

  const onToShopping = (): void => {
    void (async () => {
      try {
        await setShoppingServings(id, chosen);
      } catch (err) {
        toast.show(messageOf(err));
        return;
      }
      toast.show(
        `Zur Einkaufsliste hinzugefügt (${chosen} ${
          chosen === 1 ? "Portion" : "Portionen"
        }) – du findest sie unter «Einkauf».`,
      );
    })();
  };

  const onToggleCollection = (collection: Collection, add: boolean): void => {
    void write(() =>
      add
        ? addRecipeToCollection(collection.id, id)
        : removeRecipeFromCollection(collection.id, id),
    ).then(reloadCollections);
  };

  return (
    <div className="detail">
      <div className="d-top">
        <button
          type="button"
          className="iconbtn"
          aria-label="Zurück"
          onClick={() => backToLibrary()}
        >
          <Icon name="back" />
        </button>
        <div className="d-top-r">
          <button type="button" className="btn sm" onClick={onShare}>
            Teilen
          </button>
          {authed ? (
            <Link route={{ name: "edit", id }} className="btn sm">
              Bearbeiten
            </Link>
          ) : null}
        </div>
      </div>

      <div className="d-grid">
        <Gallery
          recipeId={recipe.id}
          photos={recipe.photos}
          title={recipe.title}
        />

        <div className="d-head">
          <span className="tag">{seasonsText(recipe.seasons)}</span>
          <h1 className="d-title">{recipe.title}</h1>
          {recipe.description === "" ? null : (
            <p className="d-desc">{recipe.description}</p>
          )}
          {recipe.cuisine === "" ? null : (
            <p className="d-desc">{recipe.cuisine}</p>
          )}
          <div className="rate">
            <span className="lbl">
              {authed ? "Deine Bewertung" : "Bewertung"}
            </span>
            {authed ? (
              <Stars value={recipe.rating} onChange={onRate} size={15} />
            ) : (
              <>
                <Stars value={recipe.rating} size={17} />
                <button type="button" className="linkbtn" onClick={login}>
                  <Icon name="lock" size={14} />
                  Anmelden zum Bewerten
                </button>
              </>
            )}
          </div>
          <p className="d-cooked">
            {recipe.last_cooked === null
              ? "noch nie gekocht"
              : `zuletzt gekocht: ${formatCookedDate(recipe.last_cooked)}`}
          </p>
          <div className="times">
            <div>
              <small>Vorbereitung</small>
              <b>
                {recipe.prep_min > 0 ? formatMinutes(recipe.prep_min) : "–"}
              </b>
            </div>
            <div>
              <small>Kochen</small>
              <b>
                {recipe.cook_min > 0 ? formatMinutes(recipe.cook_min) : "–"}
              </b>
            </div>
            <div className="tot">
              <small>Total</small>
              <b>
                {recipe.total_min > 0 ? formatMinutes(recipe.total_min) : "–"}
              </b>
            </div>
          </div>
          {recipe.source_url === "" ? null : (
            <a
              className="src"
              href={recipe.source_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="src-link">
                <Icon name="link" size={15} />
                <span>Original ansehen</span>
                <Icon name="external" size={14} />
              </span>
              {recipe.translated ? <em>übersetzt</em> : null}
            </a>
          )}
        </div>

        <section className="d-ingr panel">
          <div className="panel-head">
            <h2>Zutaten</h2>
            <ServingsStepper
              value={chosen}
              onChange={(value) => setChosenFor({ id, value })}
            />
          </div>
          {chosen === recipe.servings ? null : (
            <p className="scaled">
              Mengen umgerechnet von {recipe.servings} auf {chosen} Portionen.{" "}
              <button
                type="button"
                className="linkbtn"
                onClick={() => setChosenFor(null)}
              >
                Zurück
              </button>
            </p>
          )}
          {groups.map((group) => (
            <Fragment key={group.section === "" ? "__all" : group.section}>
              {group.section === "" ? null : (
                <h3 className="flabel">{group.section}</h3>
              )}
              <ul className="inglist">
                {group.entries.map(({ ingredient, index }) => (
                  <li
                    key={index}
                    className={checked.has(index) ? "ing on" : "ing"}
                    role="checkbox"
                    aria-checked={checked.has(index)}
                    tabIndex={0}
                    onClick={() => toggleChecked(index)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleChecked(index);
                      }
                    }}
                  >
                    <span className="box">
                      <Icon name="check" size={16} />
                    </span>
                    <span className="amt">
                      {amountText(ingredient, factor)}
                    </span>
                    <span className="txt">
                      {ingredient.name}
                      {ingredient.note === "" ? null : (
                        <small>{ingredient.note}</small>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Fragment>
          ))}
          {authed ? (
            <Button block onClick={onToShopping}>
              <Icon name="cart" size={20} />
              Zur Einkaufsliste
            </Button>
          ) : (
            <Button block variant="locked" onClick={login}>
              <Icon name="lock" size={18} />
              Zur Einkaufsliste – Anmelden
            </Button>
          )}
        </section>

        <section className="d-steps">
          <h2>Zubereitung</h2>
          <ol className="steps">
            {recipe.steps.map((step, index) => (
              <li className="step" key={index}>
                <span className="num">{index + 1}</span>
                <div>
                  <p>{step.text}</p>
                  {step.timer_min === null || step.timer_min <= 0 ? null : (
                    <span className="pill">
                      <Icon name="timer" size={14} />
                      Timer {formatMinutes(step.timer_min)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="d-hist panel">
          <div className="panel-head">
            <h2>Verlauf</h2>
            <span className="tag">{recipe.cooked_count}× gekocht</span>
          </div>
          {recipe.cook_log === undefined ? null : recipe.cook_log.length ===
            0 ? (
            <p className="muted">Noch nie gekocht. Wird Zeit!</p>
          ) : (
            <ol className="hist">
              {recipe.cook_log.map((entry) => (
                <li key={entry.id}>
                  <b>{formatCookedDate(entry.cooked_on)}</b>
                  {entry.note === "" ? (
                    <p className="nonote">ohne Notiz</p>
                  ) : (
                    <p>«{entry.note}»</p>
                  )}
                  <button
                    type="button"
                    className="linkbtn"
                    onClick={() => void write(() => deleteCooked(id, entry.id))}
                  >
                    <Icon name="trash" size={16} />
                    Löschen
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="d-meta">
          <h3>Tags</h3>
          <div className="wrapchips">
            {recipe.tags.map((tag) => (
              <span key={tag} className="pill">
                {tag}
              </span>
            ))}
          </div>
          <h3>Sammlungen</h3>
          <div className="wrapchips">
            {recipe.collections.length === 0 ? (
              <span className="muted">In keiner Sammlung</span>
            ) : (
              recipe.collections.map((collection) => (
                <span key={collection.id} className="pill">
                  <Icon name="folder" size={14} />
                  {collection.name}
                </span>
              ))
            )}
            {authed ? (
              <button
                type="button"
                className="pill add"
                onClick={() => setSheet("collections")}
              >
                <Icon name="plus" size={14} />
                Sammlung
              </button>
            ) : null}
          </div>
        </section>
      </div>

      <div className="actionbar duo">
        <Link
          route={{ name: "cook", id, servings: chosen }}
          className="btn primary"
        >
          <span>Jetzt kochen</span>
        </Link>
        {authed ? (
          <Button onClick={() => setSheet("cooked")}>
            <span>Heute gekocht</span>
          </Button>
        ) : (
          <Button variant="locked" onClick={login}>
            <Icon name="lock" size={18} />
            <span>Heute gekocht</span>
          </Button>
        )}
      </div>

      <Sheet
        open={sheet === "cooked"}
        onClose={() => setSheet(null)}
        title="Heute gekocht"
      >
        <CookedSheet
          title={recipe.title}
          onLogged={(note) => {
            setSheet(null);
            void write(() => logCooked(id, { note }));
          }}
        />
      </Sheet>
      <Sheet
        open={sheet === "collections"}
        onClose={() => setSheet(null)}
        title="Sammlungen"
      >
        <CollectionsSheet recipe={recipe} onToggle={onToggleCollection} />
      </Sheet>
    </div>
  );
}
