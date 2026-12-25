// The "Heute" start page: hero with the season tag, the search and the surprise
// draw (.surprise card), one horizontal row per server suggestion row, and the
// "Zuletzt gekocht" list (.rowlist/.rrow).

import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactElement } from "react";

import { photoURL } from "../../api/photos";
import { getHome, getSurprise } from "../../api/recipes";
import type { Home, RecipeCard as RecipeCardData } from "../../api/types";
import { Link, navigate } from "../../app/routing";
import { MoreButton } from "../../app/Shell";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import {
  formatCookedDate,
  formatMinutes,
  placeholderClass,
  seasonLabel,
} from "../../components/format";
import { Icon } from "../../components/Icon";
import { RecipeCard } from "../../components/RecipeCard";
import { Spinner } from "../../components/Spinner";
import { Stars } from "../../components/Stars";

// Thumb is a small recipe image (surprise card, recent rows): photo or the
// same placeholder RecipeCard uses.
function Thumb({
  card,
  size = 28,
}: {
  card: RecipeCardData;
  size?: number;
}): ReactElement {
  if (card.photo_id !== null) {
    return (
      <img
        src={photoURL(card.photo_id, "small")}
        alt=""
        loading="lazy"
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    );
  }
  return (
    <div className={placeholderClass(card.id)}>
      <Icon name="pot" size={size} />
    </div>
  );
}

function recentLine(card: RecipeCardData): string {
  const cooked = `${card.cooked_count}× gekocht`;
  return card.last_cooked === null
    ? cooked
    : `${formatCookedDate(card.last_cooked)} · ${cooked}`;
}

function SurpriseCard({
  card,
  season,
}: {
  card: RecipeCardData;
  season: Home["season"];
}): ReactElement {
  const fits = card.seasons.includes(season);
  return (
    <Link route={{ name: "recipe", id: card.id }} className="surprise">
      <div className="s-img">
        <Thumb card={card} />
      </div>
      <div className="s-txt">
        <small>Wie wär’s mit …</small>
        <b>{card.title}</b>
        <span>
          {card.total_min > 0 ? `${formatMinutes(card.total_min)} · ` : null}
          {fits ? `Passt zum ${seasonLabel(season)}` : "Passt immer"}
        </span>
      </div>
      <Icon name="next" size={20} />
    </Link>
  );
}

export function HomePage() {
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const [surprise, setSurprise] = useState<RecipeCardData | null | undefined>(
    undefined,
  );
  const [surpriseHint, setSurpriseHint] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  // The hero's search goes to the library with its q: searching is the
  // library's job, the start page only sends the reader there.
  const submitSearch = (event: FormEvent): void => {
    event.preventDefault();
    const term = query.trim();
    navigate({
      name: "library",
      query: term === "" ? "" : `?q=${encodeURIComponent(term)}`,
    });
  };

  useEffect(() => {
    let cancelled = false;
    getHome()
      .then((data) => {
        if (!cancelled) setHome(data);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(
          cause instanceof Error
            ? cause.message
            : "Der Startbildschirm konnte nicht geladen werden.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  // A retry clears the old error in the click handler and shows the spinner
  // again while the fresh home feed loads.
  const retry = useCallback(() => {
    setError(null);
    setReload((n) => n + 1);
  }, []);

  const draw = useCallback(() => {
    setDrawn(true);
    setSurpriseHint(null);
    getSurprise()
      .then((recipe) => setSurprise(recipe))
      .catch((cause: unknown) => {
        setSurpriseHint(
          cause instanceof Error
            ? cause.message
            : "Die Überraschung hat nicht geklappt.",
        );
      });
  }, []);

  if (home === null) {
    if (error !== null) {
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
            {error}
          </EmptyState>
        </div>
      );
    }
    return (
      <div className="screen">
        <Spinner />
      </div>
    );
  }

  const empty = home.rows.length === 0 && home.recent.length === 0;

  return (
    <div className="screen home">
      <header className="topbar only-phone">
        <div className="brand">
          <b>Cooking</b>
        </div>
        <MoreButton />
      </header>
      <section className="hero">
        <p className="tag">{seasonLabel(home.season)}</p>
        <h1 className="display">Was kochen wir heute?</h1>
        <div className="hero-tools">
          <form className="search" role="search" onSubmit={submitSearch}>
            <Icon name="search" size={20} />
            <input
              type="search"
              placeholder="Rezept, Zutat oder Tag suchen"
              aria-label="Rezept, Zutat oder Tag suchen"
              enterKeyHint="search"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </form>
          <Button variant="yellow" onClick={draw}>
            <Icon name="shuffle" size={20} />
            {drawn ? "Nochmal" : "Überrasch mich"}
          </Button>
        </div>
        {surprise != null ? (
          <SurpriseCard card={surprise} season={home.season} />
        ) : null}
        {surprise === null ? (
          <p className="hint">
            Heute hat die Überraschung leider leer ausgezogen – stöbere durch
            deine Rezepte.
          </p>
        ) : null}
        {surpriseHint !== null ? <p className="hint">{surpriseHint}</p> : null}
      </section>
      {empty ? (
        <EmptyState
          title="Noch keine Rezepte"
          actions={
            <Link route={{ name: "new" }} className="btn primary">
              Rezept hinzufügen
            </Link>
          }
        >
          Lege dein erstes Rezept an – dann schlägt Cooking dir hier etwas vor.
        </EmptyState>
      ) : (
        <div className="home-cols">
          <div className="home-main">
            {home.rows.map((row) => (
              <div key={row.key}>
                <div className="sec">
                  <h2>{row.title}</h2>
                </div>
                <div className="hs">
                  {row.recipes.map((card) => (
                    <RecipeCard
                      key={card.id}
                      card={card}
                      big={row.key === "season"}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
          {home.recent.length === 0 ? null : (
            <aside>
              <div className="sec">
                <h2>Zuletzt gekocht</h2>
              </div>
              <div className="rowlist">
                {home.recent.map((card) => (
                  <Link
                    key={card.id}
                    route={{ name: "recipe", id: card.id }}
                    className="rrow"
                  >
                    <div className="rthumb">
                      <Thumb card={card} size={22} />
                    </div>
                    <div className="rtxt">
                      <b>{card.title}</b>
                      <span>{recentLine(card)}</span>
                    </div>
                    <Stars value={card.rating} />
                  </Link>
                ))}
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
