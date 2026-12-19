// The "Rezepte" library: debounced search, filter chips opening option sheets,
// the sort sheet, the collections strip and the result grid. The whole filter
// state lives in the /rezepte query string, so reload and back keep it.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";

import { createCollection } from "../../api/collections";
import { getCuisines, getRecipes, getTags } from "../../api/recipes";
import type { RecipeCard } from "../../api/types";
import { useAuth } from "../../app/auth";
import { useCollections } from "../../app/collections";
import { Link, navigate, replaceRoute, useRoute } from "../../app/routing";
import { MoreButton } from "../../app/Shell";
import { useToast } from "../../app/toast";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { PageHeader } from "../../components/PageHeader";
import { RecipeCard as RecipeCardView } from "../../components/RecipeCard";
import { Sheet } from "../../components/Sheet";
import { Spinner } from "../../components/Spinner";
import {
  activeFilterCount,
  chipLabel,
  clearFilters,
  FILTERS,
  filterValue,
  parseLibraryQuery,
  SORTS,
  sortLabel,
  toRecipeQuery,
  toQueryString,
  withFilter,
} from "./filters";
import type {
  FilterDef,
  FilterKey,
  FilterOption,
  LibraryState,
} from "./filters";

type SheetKey = FilterKey | "sort" | "newcol";

const DEBOUNCE_MS = 250;

// One load's answer, keyed by the request it came from: a stale key means the
// page is loading again (changed filters, or a retry).
interface ListResult {
  key: string;
  recipes: RecipeCard[];
  error: string | null;
}

interface Vocab {
  key: number;
  cuisines: string[];
  tags: string[];
  error: boolean;
}

function message(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function countLabel(count: number): string {
  return `${count} ${count === 1 ? "Rezept" : "Rezepte"}`;
}

function Caret(): ReactElement {
  return (
    <svg
      className="caret"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      aria-hidden="true"
    >
      <path
        d="M2 3.5l3 3 3-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function OptionList({
  options,
  selected,
  onPick,
}: {
  options: FilterOption[];
  selected: string | null;
  onPick: (value: string) => void;
}): ReactElement {
  return (
    <div className="optlist">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === selected ? "opt on" : "opt"}
          onClick={() => onPick(option.value)}
        >
          <span>
            {option.icon === undefined ? null : (
              <Icon name={option.icon} size={18} />
            )}
            {option.label}
          </span>
          <i className="radio">
            <Icon name="check" size={14} />
          </i>
        </button>
      ))}
    </div>
  );
}

export function LibraryPage() {
  const route = useRoute();
  const query = route.name === "library" ? route.query : "";
  const state = useMemo(() => parseLibraryQuery(query), [query]);
  const { me } = useAuth();
  const toast = useToast();

  const [text, setText] = useState(state.q);
  const pushed = useRef(state.q);
  const [sheet, setSheet] = useState<SheetKey | null>(null);
  const [result, setResult] = useState<ListResult | null>(null);
  const [reload, setReload] = useState(0);
  const [vocab, setVocab] = useState<Vocab | null>(null);
  const { collections, reload: reloadCollections } = useCollections();
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);

  const go = useCallback((next: LibraryState) => {
    navigate({ name: "library", query: toQueryString(next) });
  }, []);

  // goReplace is for search-text changes: they replace the history entry (one
  // entry per search, not one per typed pause), while entering the library and
  // picking a filter keep pushing.
  const goReplace = useCallback((next: LibraryState) => {
    replaceRoute({ name: "library", query: toQueryString(next) });
  }, []);

  const resultKey = `${toQueryString(state)}#${reload}`;

  // The results follow the URL state.
  useEffect(() => {
    let cancelled = false;
    getRecipes(toRecipeQuery(state))
      .then((list) => {
        if (!cancelled)
          setResult({ key: resultKey, recipes: list, error: null });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setResult({
          key: resultKey,
          recipes: [],
          error: message(cause, "Die Rezepte konnten nicht geladen werden."),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [state, resultKey]);

  // Cuisine and tag vocabulary for the option sheets.
  useEffect(() => {
    let cancelled = false;
    Promise.all([getCuisines(), getTags()])
      .then(([nextCuisines, nextTags]) => {
        if (cancelled) return;
        setVocab({
          key: reload,
          cuisines: nextCuisines,
          tags: nextTags,
          error: false,
        });
      })
      .catch(() => {
        // The sheets then offer a retry instead of options.
        if (!cancelled)
          setVocab({ key: reload, cuisines: [], tags: [], error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  // Keep the input in step with the URL (back/forward, filter changes).
  useEffect(() => {
    if (state.q !== pushed.current) {
      pushed.current = state.q;
      setText(state.q);
    }
  }, [state.q]);

  // Typing sets the search after a short pause, never per keystroke, and never
  // per pause as a history entry either.
  useEffect(() => {
    if (text === pushed.current) return;
    const timer = window.setTimeout(() => {
      pushed.current = text;
      goReplace({ ...state, q: text });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text, state, goReplace]);

  const clearSearch = useCallback(() => {
    pushed.current = "";
    setText("");
    goReplace({ ...state, q: "" });
  }, [goReplace, state]);

  const pick = useCallback(
    (key: FilterKey, value: string) => {
      setSheet(null);
      go(withFilter(state, key, value));
    },
    [go, state],
  );

  const clearOne = useCallback(
    (key: FilterKey) => {
      setSheet(null);
      go(withFilter(state, key, null));
    },
    [go, state],
  );

  const resetAll = useCallback(() => {
    setSheet(null);
    go(clearFilters(state));
  }, [go, state]);

  const retry = useCallback(() => setReload((n) => n + 1), []);

  const create = useCallback(() => {
    const name = newName.trim();
    if (name === "" || saving) return;
    setSaving(true);
    createCollection(name)
      .then(() => {
        setSaving(false);
        setNewName("");
        setSheet(null);
        reloadCollections();
        toast.show("Sammlung angelegt");
      })
      .catch((cause: unknown) => {
        setSaving(false);
        toast.show(
          message(cause, "Die Sammlung konnte nicht angelegt werden."),
        );
      });
  }, [newName, saving, toast, reloadCollections]);

  const filtersActive = activeFilterCount(state) > 0;
  const sheetDef: FilterDef | null =
    sheet !== null && sheet !== "sort" && sheet !== "newcol"
      ? (FILTERS.find((def) => def.key === sheet) ?? null)
      : null;
  const view = result !== null && result.key === resultKey ? result : null;
  const vocabView = vocab !== null && vocab.key === reload ? vocab : null;

  const sheetOptions: FilterOption[] | null =
    sheetDef === null
      ? null
      : sheetDef.options !== null
        ? sheetDef.options
        : vocabView === null || vocabView.error
          ? null
          : (sheetDef.key === "cuisine"
              ? vocabView.cuisines
              : vocabView.tags
            ).map((value) => ({ value, label: value }));

  return (
    <PageHeader title="Rezepte" right={<MoreButton />}>
      <div className="searchrow">
        <label className={text === "" ? "search" : "search has"}>
          <Icon name="search" size={20} />
          <input
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            value={text}
            placeholder="Titel, Zutaten, Notizen durchsuchen"
            aria-label="Suche"
            onChange={(event) => setText(event.target.value)}
          />
          <button
            type="button"
            className="clear"
            aria-label="Suche leeren"
            onClick={clearSearch}
          >
            <Icon name="x" size={16} />
          </button>
        </label>
      </div>

      {collections.length === 0 && me?.authenticated !== true ? null : (
        <>
          <div className="sec tight">
            <h2 className="small">Sammlungen</h2>
          </div>
          <div className="hs cols">
            {collections.map((collection) => (
              <Link
                key={collection.id}
                route={{ name: "collection", id: collection.id }}
                className="colcard"
              >
                <Icon name="folder" size={20} />
                <span className="ctxt">
                  <b>{collection.name}</b>
                  <small>{countLabel(collection.count)}</small>
                </span>
              </Link>
            ))}
            {me?.authenticated === true ? (
              <button
                type="button"
                className="colcard new"
                onClick={() => setSheet("newcol")}
              >
                <Icon name="plus" size={20} />
                <span className="ctxt">
                  <b>Neue Sammlung</b>
                </span>
              </button>
            ) : null}
          </div>
        </>
      )}

      <div className="hs chips">
        {filtersActive ? (
          <Chip reset onClick={resetAll}>
            <Icon name="x" size={15} />
            Filter zurücksetzen
          </Chip>
        ) : null}
        {FILTERS.map((def) => (
          <Chip
            key={def.key}
            on={filterValue(state, def.key) !== null}
            onClick={() => setSheet(def.key)}
          >
            {chipLabel(def, state)}
            <Caret />
          </Chip>
        ))}
      </div>

      {view === null ? (
        <Spinner />
      ) : view.error !== null ? (
        <EmptyState
          title="Da ist etwas schiefgelaufen"
          actions={
            <Button variant="primary" onClick={retry}>
              Nochmal versuchen
            </Button>
          }
        >
          {view.error}
        </EmptyState>
      ) : view.recipes.length === 0 ? (
        <EmptyState
          title="Hier köchelt gerade nichts"
          actions={
            filtersActive ? (
              <Button onClick={resetAll}>Filter zurücksetzen</Button>
            ) : undefined
          }
        >
          {state.q === ""
            ? "Kein Rezept passt zu diesen Filtern."
            : `Kein Rezept passt zu «${state.q}».`}
        </EmptyState>
      ) : (
        <>
          <div className="res-head">
            <span>{countLabel(view.recipes.length)}</span>
            <button
              type="button"
              className="linkbtn"
              onClick={() => setSheet("sort")}
            >
              <Icon name="sort" size={16} />
              {sortLabel(state.sort)}
            </button>
          </div>
          <div className="cardgrid">
            {view.recipes.map((card) => (
              <RecipeCardView key={card.id} card={card} />
            ))}
          </div>
        </>
      )}

      <Sheet
        open={sheet !== null}
        onClose={() => setSheet(null)}
        title={
          sheet === "sort"
            ? "Sortieren"
            : sheet === "newcol"
              ? "Neue Sammlung"
              : sheetDef?.title
        }
      >
        {sheet === "sort" ? (
          <OptionList
            options={SORTS.map((sort) => ({
              value: sort.value,
              label: sort.label,
            }))}
            selected={state.sort}
            onPick={(value) => {
              setSheet(null);
              go({ ...state, sort: value as LibraryState["sort"] });
            }}
          />
        ) : sheet === "newcol" ? (
          <>
            <input
              className="input"
              type="text"
              value={newName}
              placeholder="z. B. Sonntagsküche"
              aria-label="Name"
              onChange={(event) => setNewName(event.target.value)}
            />
            <Button
              variant="primary"
              block
              disabled={newName.trim() === "" || saving}
              onClick={create}
            >
              Anlegen
            </Button>
          </>
        ) : sheetDef === null ? null : sheetOptions === null ? (
          vocabView?.error === true ? (
            <EmptyState
              title="Die Auswahl konnte nicht geladen werden"
              actions={
                <Button variant="primary" onClick={retry}>
                  Nochmal versuchen
                </Button>
              }
            />
          ) : (
            <Spinner />
          )
        ) : (
          <>
            <OptionList
              options={sheetOptions}
              selected={filterValue(state, sheetDef.key)}
              onPick={(value) => pick(sheetDef.key, value)}
            />
            <div className="sheet-actions">
              <Button onClick={() => clearOne(sheetDef.key)}>
                Zurücksetzen
              </Button>
              <Button variant="primary" grow onClick={() => setSheet(null)}>
                {countLabel(view?.recipes.length ?? 0)} anzeigen
              </Button>
            </div>
          </>
        )}
      </Sheet>
    </PageHeader>
  );
}
