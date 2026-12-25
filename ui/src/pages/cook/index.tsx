// Cook mode: one step at a time, full screen, with the step's ingredients, a
// timer per step, and a screen wake lock while it runs.

import { useEffect, useState } from "react";

import { backToRecipe } from "../../app/routing";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { Sheet } from "../../components/Sheet";
import { LoadFallback } from "../recipe/LoadFallback";
import { ServingsStepper } from "../recipe/ServingsStepper";
import { amountText } from "../recipe/scale";
import { useRecipe } from "../recipe/useRecipe";
import { armAudio, beep } from "./beep";
import { ingredientsForStep } from "./ingredients";
import {
  expireTimer,
  formatClock,
  initialTimer,
  pauseTimer,
  startTimer,
  timerRemaining,
} from "./timer";
import type { StepTimer } from "./timer";
import { useWakeLock } from "./useWakeLock";

const TIMER_LABEL: Record<string, string> = {
  idle: "Timer starten",
  run: "läuft – tippen für Pause",
  pause: "pausiert – weiter",
  done: "Fertig! Nochmal starten",
};

export function CookPage({
  id,
  initialServings,
}: {
  id: number;
  /** The servings chosen on the recipe page (?p= in the cook route). */
  initialServings?: number;
}) {
  const { recipe, status, error, reload } = useRecipe(id);
  const awake = useWakeLock();

  const [step, setStep] = useState(0);
  const [servings, setServings] = useState<number | null>(
    initialServings ?? null,
  );
  const [timers, setTimers] = useState<Record<number, StepTimer>>({});
  const [allOpen, setAllOpen] = useState(false);

  const steps = recipe?.steps ?? [];
  const index = Math.min(step, Math.max(0, steps.length - 1));
  const current = steps[index];
  const minutes = current?.timer_min ?? 0;
  const timer = timers[index];

  const putTimer = (at: number, next: StepTimer): void => {
    setTimers((prev) => ({ ...prev, [at]: next }));
  };

  // removeTimer is the "Zurücksetzen" button: back to the untouched chip.
  const removeTimer = (at: number): void => {
    setTimers((prev) => {
      const next = { ...prev };
      delete next[at];
      return next;
    });
  };

  // The countdown is measured against an end timestamp (Date.now()), never
  // counted down tick by tick; this interval only refreshes the display and
  // flips a run-out timer to done.
  const anyRunning = Object.values(timers).some((entry) => entry.running);
  useEffect(() => {
    if (!anyRunning) return;
    const tick = window.setInterval(() => {
      const now = Date.now();
      let completed = false;
      const next: Record<number, StepTimer> = {};
      for (const key of Object.keys(timers)) {
        const at = Number(key);
        const entry = timers[at];
        const expired = expireTimer(entry, now);
        if (expired.done && !entry.done) completed = true;
        next[at] = expired.done
          ? expired
          : { ...expired, remainingMs: timerRemaining(expired, now) };
      }
      setTimers(next);
      if (completed) {
        // iOS cannot vibrate from a page: the beep is the alert there.
        navigator.vibrate?.(200);
        beep();
      }
    }, 250);
    return () => window.clearInterval(tick);
  }, [anyRunning, timers]);

  if (status !== "ready" || recipe === null) {
    return (
      <LoadFallback
        status={status}
        error={error}
        onRetry={() => void reload()}
      />
    );
  }

  const chosen = servings ?? recipe.servings;
  const factor = recipe.servings > 0 ? chosen / recipe.servings : 1;
  // Leaving cook mode goes back to the recipe the reader came from; a cook
  // link opened on its own lands on the recipe page instead of doing nothing.
  const endCooking = (): void => backToRecipe(id);

  const toggleTimer = (): void => {
    const now = Date.now();
    const existing = timers[index] ?? initialTimer(minutes);
    if (!existing.running) {
      // The tap that starts the timer also arms the beep: iOS allows audio to
      // start only from a gesture.
      armAudio();
    }
    putTimer(
      index,
      existing.running
        ? pauseTimer(existing, now)
        : startTimer(existing, now, minutes),
    );
  };

  const remaining = timer === undefined ? minutes * 60_000 : timer.remainingMs;
  const timerState =
    timer === undefined
      ? "idle"
      : timer.done
        ? "done"
        : timer.running
          ? "run"
          : "pause";
  // The pill row holds the timers of the other steps while they run AND after
  // they finish: an alert is easy to miss (iOS cannot vibrate), so a "Fertig"
  // waits here until it is tapped — which jumps to its step and clears it.
  const others = Object.entries(timers).filter(
    ([key, entry]) => Number(key) !== index && (entry.running || entry.done),
  );
  const stepIngredients =
    current === undefined
      ? []
      : ingredientsForStep(current.text, recipe.ingredients);

  return (
    <div className="cook">
      <div className="cook-top">
        <button
          type="button"
          className="iconbtn"
          aria-label="Kochmodus beenden"
          onClick={endCooking}
        >
          <Icon name="x" />
        </button>
        <div className="cook-title">
          <small>
            Kochmodus · {chosen} {chosen === 1 ? "Portion" : "Portionen"}
          </small>
          <b>{recipe.title}</b>
        </div>
        {awake ? (
          <span className="awake">
            <Icon name="eye" size={16} />
            <span>Bildschirm bleibt an</span>
          </span>
        ) : null}
      </div>

      <div className="cook-prog">
        {steps.map((_, i) => (
          <i key={i} className={i <= index ? "on" : undefined} />
        ))}
      </div>

      {others.length === 0 ? null : (
        <div className="cook-running">
          {others.map(([key, entry]) => {
            const at = Number(key);
            return (
              <button
                key={key}
                type="button"
                className={entry.done ? "pill done" : "pill run"}
                onClick={() => {
                  setStep(at);
                  if (entry.done) removeTimer(at);
                }}
              >
                <Icon name={entry.done ? "check" : "timer"} size={14} />
                Schritt {at + 1} ·{" "}
                <b>{entry.done ? "Fertig" : formatClock(entry.remainingMs)}</b>
              </button>
            );
          })}
        </div>
      )}

      {/* Keyed by step: every step starts scrolled to its top. */}
      <div className="cook-main" key={index}>
        <div className="cook-inner">
          {current === undefined ? (
            <EmptyState title="Keine Schritte">
              Dieses Rezept hat noch keine Zubereitungsschritte.
            </EmptyState>
          ) : (
            <>
              <div className="cook-text">
                <p className="cook-count">
                  Schritt <b>{index + 1}</b> von {steps.length}
                </p>
                <p className="cook-step">{current.text}</p>
                {minutes > 0 ? (
                  <div className="cook-timer">
                    <button
                      type="button"
                      className={`timer ${timerState}`}
                      onClick={toggleTimer}
                    >
                      <Icon
                        name={
                          timerState === "run"
                            ? "pause"
                            : timerState === "done"
                              ? "check"
                              : "play"
                        }
                        size={32}
                      />
                      <b>{formatClock(remaining)}</b>
                      <span>{TIMER_LABEL[timerState]}</span>
                    </button>
                    {timer === undefined ? null : (
                      <button
                        type="button"
                        className="linkbtn"
                        onClick={() => removeTimer(index)}
                      >
                        Timer zurücksetzen
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
              <div
                className={
                  stepIngredients.length === 0 ? "cook-ing none" : "cook-ing"
                }
              >
                <h3>Dafür brauchst du</h3>
                {stepIngredients.length === 0 ? (
                  <p>Nichts Neues – alles ist schon im Topf.</p>
                ) : (
                  <ul>
                    {stepIngredients.map((ingredient) => (
                      <li key={ingredient.name}>
                        <b>{amountText(ingredient, factor)}</b>{" "}
                        {ingredient.name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <Button variant="ghost" block onClick={() => setAllOpen(true)}>
                <Icon name="list" size={20} />
                Alle Zutaten
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="cook-nav">
        <Button
          size="big"
          disabled={index === 0}
          onClick={() => setStep(index - 1)}
        >
          <Icon name="back" size={24} />
          Zurück
        </Button>
        {index >= steps.length - 1 ? (
          <Button size="big" variant="primary" grow onClick={endCooking}>
            <Icon name="check" size={24} />
            Fertig
          </Button>
        ) : (
          <Button
            size="big"
            variant="primary"
            grow
            onClick={() => setStep(index + 1)}
          >
            Weiter
            <Icon name="next" size={24} />
          </Button>
        )}
      </div>

      <Sheet
        open={allOpen}
        onClose={() => setAllOpen(false)}
        title="Alle Zutaten"
      >
        <ServingsStepper value={chosen} onChange={setServings} />
        {chosen === recipe.servings ? null : (
          <p className="scaled">
            Mengen umgerechnet von {recipe.servings} auf {chosen} Portionen.{" "}
            <button
              type="button"
              className="linkbtn"
              onClick={() => setServings(null)}
            >
              Zurück
            </button>
          </p>
        )}
        <ul className="inglist">
          {recipe.ingredients.map((ingredient) => (
            <li key={ingredient.name} className="ing">
              <span className="amt">{amountText(ingredient, factor)}</span>
              <span className="txt">
                {ingredient.name}
                {ingredient.note === "" ? null : (
                  <small>{ingredient.note}</small>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}
