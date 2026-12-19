// RecipeCard is the mock's recipe card (.card): photo or tinted placeholder,
// season mark, title, time + stars, and the "zuletzt gekocht" line. The whole
// card links to the recipe. `big` is the wide hero row variant, `badge`
// replaces the season mark label, `reason` replaces the cooked line.

import type { ReactElement } from "react";

import type { RecipeCard as RecipeCardData, Season } from "../api/types";
import { photoURL } from "../api/photos";
import { Link } from "../app/routing";
import {
  formatCookedDate,
  formatMinutes,
  seasonLabel,
  SEASON_ICONS,
} from "./format";
import { Icon } from "./Icon";
import { Stars } from "./Stars";

export interface RecipeCardProps {
  card: RecipeCardData;
  big?: boolean;
  badge?: string;
  reason?: string;
}

// Deterministic placeholder tints (the token soft colours) per recipe id.
const TINTS = [
  "var(--accent-soft)",
  "var(--warn-soft)",
  "var(--green-soft)",
  "var(--ice-soft)",
];

function currentSeason(): Season {
  const month = new Date().getMonth();
  if (month <= 1 || month === 11) return "winter";
  if (month <= 4) return "spring";
  if (month <= 7) return "summer";
  return "autumn";
}

function Photo({ card }: { card: RecipeCardData }): ReactElement {
  if (card.photo_id !== null) {
    return <img src={photoURL(card.photo_id, "small")} alt="" loading="lazy" />;
  }
  return (
    <div
      className="card-ph"
      style={{ background: TINTS[card.id % TINTS.length] }}
    >
      <Icon name="pot" size={30} />
    </div>
  );
}

// SeasonMark is the mock's season mark: an all-year recipe (no seasons) reads
// "Immer", an out-of-season one keeps its season but dimmed (off). The season
// is read from the date (the mark appears on every screen, not just the home
// feed).
function SeasonMark({
  seasons,
  badge,
}: {
  seasons: Season[];
  badge?: string;
}): ReactElement {
  const now = currentSeason();
  const allYear = seasons.length === 0;
  const out = !allYear && !seasons.includes(now);
  const season = seasons.includes(now) ? now : seasons[0];
  const label = allYear ? "Immer" : seasonLabel(season);
  return (
    <span
      className={`smark${out ? " off" : ""} s-${allYear ? "immer" : season}`}
    >
      <Icon name={allYear ? "infinity" : SEASON_ICONS[season]} size={13} />
      {badge ?? label}
    </span>
  );
}

function cookedLine(card: RecipeCardData): string {
  if (card.last_cooked !== null) {
    return `zuletzt gekocht ${formatCookedDate(card.last_cooked)}`;
  }
  if (card.cooked_count > 0) return `${card.cooked_count}-mal gekocht`;
  return "noch nie gekocht";
}

export function RecipeCard({
  card,
  big,
  badge,
  reason,
}: RecipeCardProps): ReactElement {
  return (
    <Link
      route={{ name: "recipe", id: card.id }}
      className={big ? "card big" : "card"}
    >
      <div className="card-img">
        <Photo card={card} />
        <SeasonMark seasons={card.seasons} badge={badge} />
      </div>
      <div className="card-body">
        <h3>{card.title}</h3>
        <div className="meta">
          {card.total_min > 0 ? (
            <span className="mi">
              <Icon name="clock" size={13} />
              {formatMinutes(card.total_min)}
            </span>
          ) : null}
          <Stars value={card.rating} />
        </div>
        <div className="meta">
          {reason === undefined ? (
            <span className="mi">
              <Icon name="history" size={13} />
              {cookedLine(card)}
            </span>
          ) : (
            <span className="why">
              <Icon name="sparkle" size={13} />
              {reason}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
