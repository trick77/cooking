// The "Aus dem Web" import: the URL field, the gentle progress view (one
// request, the steps are animated on a timer) and the results that need a
// decision: an existing duplicate or an import error. A draft goes to the
// caller as the control step (the normal form).

import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

import { importURL } from "../../api/importer";
import type { ImportResult } from "../../api/types";
import { Link } from "../../app/routing";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { SmilingPot } from "../../components/SmilingPot";
import { messageOf } from "./errors";
import { AddScreen } from "./screen";

const STEPS = ["Seite holen", "Rezept lesen", "Übersetzen und umrechnen"];
const STEP_MS = 900;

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
  const [step, setStep] = useState(0);
  const run = useRef(0);

  // One request: the three steps advance on a gentle timer and are finished
  // when the answer arrives (see start()).
  useEffect(() => {
    if (phase.name !== "progress") return;
    const timer = window.setInterval(() => {
      setStep((current) => Math.min(current + 1, STEPS.length));
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [phase.name]);

  const start = (target: string) => {
    const mine = ++run.current;
    setStep(0);
    setPhase({ name: "progress" });
    importURL(target)
      .then((result) => {
        if (mine !== run.current) return;
        setStep(STEPS.length);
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
        if (mine !== run.current) return;
        setPhase({ name: "error", message: messageOf(error) });
      });
  };

  const cancel = () => {
    run.current += 1;
    setPhase({ name: "input" });
  };

  if (phase.name === "progress") {
    return (
      <AddScreen title="Aus dem Web" onBack={cancel}>
        <div className="parsing">
          <SmilingPot />
          <h2>Einen Moment, es köchelt …</h2>
          <p className="muted">{url}</p>
          <ul className="proglist">
            {STEPS.map((label, index) => (
              <li
                key={label}
                className={
                  index < step ? "done" : index === step ? "now" : undefined
                }
              >
                {index < step ? (
                  <span className="pdone">
                    <Icon name="check" size={14} />
                  </span>
                ) : index === step ? (
                  <span className="spin" />
                ) : (
                  <span className="pwait" />
                )}
                {label}
              </li>
            ))}
          </ul>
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
        <div>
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
        <div>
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
          variant="primary"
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
