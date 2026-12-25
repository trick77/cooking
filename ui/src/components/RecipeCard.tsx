// RecipeCard is the recipe card (.card): photo or placeholder, season tag,
// title, time + stars, and the "zuletzt gekocht" line. The whole card links to
// the recipe. `big` is the wider variant of the season row, `reason`
// replaces the cooked line.

import type { ReactElement } from "react";

import type { RecipeCard as RecipeCardData, Season } from "../api/types";
import { photoURL } from "../api/photos";
import { Link } from "../app/routing";
import {
  formatCookedDate,
  formatMinutes,
  placeholderClass,
  seasonLabel,
} from "./format";
import { Icon } from "./Icon";
import { Stars } from "./Stars";

export interface RecipeCardProps {
  card: RecipeCardData;
  big?: boolean;
  reason?: string;
}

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
    <div className={placeholderClass(card.id)}>
      <Icon name="pot" size={30} />
    </div>
  );
}

// SeasonMark is the season price tag: an all-year recipe (no seasons) reads
// "Immer", an out-of-season one keeps its season but dimmed (off). The season
// is read from the date (the mark appears on every screen, not just the home
// feed).
function SeasonMark({ seasons }: { seasons: Season[] }): ReactElement {
  const now = currentSeason();
  const allYear = seasons.length === 0;
  const out = !allYear && !seasons.includes(now);
  const season = seasons.includes(now) ? now : seasons[0];
  const label = allYear ? "Immer" : seasonLabel(season);
  return <span className={out ? "tag smark off" : "tag smark"}>{label}</span>;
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
  reason,
}: RecipeCardProps): ReactElement {
  return (
    <Link
      route={{ name: "recipe", id: card.id }}
      className={big ? "card big" : "card"}
    >
      <div className="card-img">
        <Photo card={card} />
        <SeasonMark seasons={card.seasons} />
      </div>
      <div className="card-body">
        <h3>{card.title}</h3>
        <div className="meta">
          {card.total_min > 0 ? (
            <span>{formatMinutes(card.total_min)}</span>
          ) : null}
          <Stars value={card.rating} />
        </div>
        <div className="meta">
          {reason === undefined ? (
            <span>{cookedLine(card)}</span>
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
