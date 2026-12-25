// The "Aus dem Web" import: the URL field, the progress view (the stages the
// server reports, never a guess) and the results that need a decision: an
// existing duplicate or an import error. A draft goes to the caller as the
// control step (the normal form).

import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

import { importURL } from "../../api/importer";
import type { ImportProgress } from "../../api/importer";
import type { ImportResult } from "../../api/types";
import { Link } from "../../app/routing";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { SmilingPot } from "../../components/SmilingPot";
import { messageOf } from "./errors";
import { AddScreen } from "./screen";

const STAGES: { stage: ImportProgress["stage"]; label: string }[] = [
  { stage: "fetch", label: "Seite holen" },
  { stage: "read", label: "Rezept lesen" },
  { stage: "write", label: "Zutaten und Schritte aufschreiben" },
];

// stageDetail is what is known about a stage beyond its label, "" for nothing.
function stageDetail(
  stage: ImportProgress["stage"],
  progress: ImportProgress,
): string {
  if (stage === "read" && progress.title) return `«${progress.title}»`;
  if (stage === "write" && progress.stage === "write") {
    const { ingredients = 0, steps = 0 } = progress;
    return [
      ingredients > 0
        ? `${ingredients} ${ingredients === 1 ? "Zutat" : "Zutaten"}`
        : "",
      steps > 0 ? `${steps} ${steps === 1 ? "Schritt" : "Schritte"}` : "",
    ]
      .filter((part) => part !== "")
      .join(", ");
  }
  return "";
}

// hostOf is the site's name for the progress view; a newsletter link is
// mostly tracking parameters.
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// Elapsed counts the seconds since it was mounted: the sign of life while one
// stage takes long.
function Elapsed(): ReactElement {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="elapsed">{seconds} s</span>;
}

function ProgressView({
  url,
  progress,
}: {
  url: string;
  progress: ImportProgress;
}): ReactElement {
  const current = STAGES.findIndex(({ stage }) => stage === progress.stage);
  return (
    <>
      <SmilingPot />
      <h2>Einen Moment, es köchelt …</h2>
      <p className="muted">{hostOf(url)}</p>
      <ul className="proglist">
        {STAGES.map(({ stage, label }, index) => {
          const detail = stageDetail(stage, progress);
          return (
            <li
              key={stage}
              className={
                index < current ? "done" : index === current ? "now" : undefined
              }
              aria-current={index === current ? "step" : undefined}
            >
              {index < current ? (
                <span className="pdone">
                  <Icon name="check" size={14} />
                </span>
              ) : index === current ? (
                <span className="spin" />
              ) : (
                <span className="pwait" />
              )}
              <span>
                {label}
                {detail === "" ? null : <small>{detail}</small>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="muted proghint">
        Das kann bis zu einer Minute dauern · <Elapsed />
      </p>
    </>
  );
}

type Phase =
  | { name: "input" }
  | { name: "progress" }
  | { name: "error"; message: string }
  | { name: "duplicate"; of: { id: number; title: string } };

export interface ImportScreenProps {
  /** Called with the importer's answer when a draft is ready to check. */
  onDraft: (result: ImportResult) => void;
  onBack: () => void;
}

export function ImportScreen({
  onDraft,
  onBack,
}: ImportScreenProps): ReactElement {
  const [url, setUrl] = useState("");
  const [phase, setPhase] = useState<Phase>({ name: "input" });
  const [progress, setProgress] = useState<ImportProgress>({ stage: "fetch" });
  const running = useRef<AbortController | null>(null);

  // Leaving the screen stops the import on the server too.
  useEffect(() => () => running.current?.abort(), []);

  const start = (target: string) => {
    running.current?.abort();
    const { signal } = (running.current = new AbortController());
    setProgress({ stage: "fetch" });
    setPhase({ name: "progress" });
    importURL(
      target,
      (next) => {
        if (!signal.aborted) setProgress(next);
      },
      signal,
    )
      .then((result) => {
        if (signal.aborted) return;
        if (result.duplicate_of) {
          setPhase({ name: "duplicate", of: result.duplicate_of });
        } else if (result.draft) {
          onDraft(result);
        } else {
          setPhase({
            name: "error",
            message: "Auf der Seite wurde kein Rezept gefunden.",
          });
        }
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        setPhase({ name: "error", message: messageOf(error) });
      });
  };

  const cancel = () => {
    running.current?.abort();
    setPhase({ name: "input" });
  };

  if (phase.name === "progress") {
    return (
      <AddScreen title="Aus dem Web" onBack={cancel}>
        <div className="parsing">
          <ProgressView url={url} progress={progress} />
          <Button onClick={cancel}>Abbrechen</Button>
        </div>
      </AddScreen>
    );
  }

  return (
    <AddScreen
      title="Aus dem Web"
      sub="Rezeptseite, Blog oder Magazin"
      onBack={phase.name === "input" ? onBack : cancel}
    >
      {phase.name === "duplicate" ? (
        <div className="importbox">
          <div className="notice warn">
            <Icon name="copy" size={20} />
            <p>
              <b>Dieses Rezept hast du schon:</b>{" "}
              <Link
                route={{ name: "recipe", id: phase.of.id }}
                className="linkbtn"
              >
                {phase.of.title}
              </Link>
            </p>
          </div>
          <Link
            route={{ name: "recipe", id: phase.of.id }}
            className="btn primary btnblock"
          >
            Vorhandenes Rezept öffnen
          </Link>
          <Button block onClick={cancel}>
            Andere URL einfügen
          </Button>
        </div>
      ) : null}

      {phase.name === "error" ? (
        <div className="importbox">
          <div className="notice warn">
            <Icon name="x" size={20} />
            <p>{phase.message}</p>
          </div>
          <Button variant="primary" block onClick={() => start(url)}>
            Nochmal versuchen
          </Button>
        </div>
      ) : null}

      <form
        className="importbox importform"
        onSubmit={(event) => {
          event.preventDefault();
          if (url.trim() !== "") start(url.trim());
        }}
      >
        <label className="field">
          <span>Link zum Rezept</span>
          <div className="srcfield">
            <Icon name="link" size={18} />
            <input
              className="input"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="https://…"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>
        </label>
        <Button
          variant="yellow"
          block
          type="submit"
          disabled={url.trim() === ""}
        >
          Rezept holen
        </Button>
      </form>
    </AddScreen>
  );
}
