// The add/edit screens behind /neu and /rezepte/:id/bearbeiten: the
// "Hinzufügen" choice, the URL import (import.tsx), the shared recipe form
// (form.tsx) with save, the duplicate/similar conflicts, the photo upload
// and (edit mode) loading and deleting a recipe.

import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

import { ApiError, SaveConflictError } from "../../api/http";
import { deletePhoto, uploadPhoto } from "../../api/photos";
import {
  createRecipe,
  deleteRecipe,
  getRecipe,
  updateRecipe,
} from "../../api/recipes";
import type { ImportResult, Photo, Recipe } from "../../api/types";
import { useAuth } from "../../app/auth";
import { backToRecipe, Link, navigate } from "../../app/routing";
import { MoreButton } from "../../app/Shell";
import { useToast } from "../../app/toast";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { LockedScreen } from "../../components/LockedScreen";
import { Sheet } from "../../components/Sheet";
import { Spinner } from "../../components/Spinner";
import { messageOf } from "./errors";
import {
  draftFromInput,
  draftFromRecipe,
  emptyDraft,
  RecipeForm,
} from "./form";
import type { Draft, NewPhoto, SavePayload } from "./form";
import { ImportScreen } from "./import";
import { AddScreen } from "./screen";

export function EditPage({ id }: { id?: number }) {
  const { me } = useAuth();
  if (me === null) {
    return (
      <div className="screen flex items-center justify-center">
        <Spinner label="Lädt" />
      </div>
    );
  }
  if (!me.authenticated) {
    return (
      <LockedScreen
        title={id === undefined ? "Rezepte hinzufügen" : "Rezept bearbeiten"}
        text="Rezepte erfassen und bearbeiten braucht ein Konto. Melde dich an – dann kannst du per Link oder von Hand loslegen."
      />
    );
  }
  return id === undefined ? (
    <NewFlow canImport={me.import} />
  ) : (
    <EditFlow id={id} />
  );
}

function NewFlow({ canImport }: { canImport: boolean }): ReactElement {
  const [mode, setMode] = useState<"choose" | "url" | "form">("choose");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [imported, setImported] = useState(false);
  const [importImages, setImportImages] = useState<string[]>([]);
  const [similar, setSimilar] = useState<{ id: number; title: string }[]>([]);

  const startManual = () => {
    setDraft(emptyDraft());
    setImported(false);
    setImportImages([]);
    setSimilar([]);
    setMode("form");
  };

  const startControl = (result: ImportResult) => {
    const importedDraft = result.draft;
    if (importedDraft === undefined) return;
    setDraft(draftFromInput(importedDraft));
    setImported(true);
    setImportImages(importedDraft.image_urls);
    setSimilar(result.similar ?? []);
    setMode("form");
  };

  if (mode === "choose") {
    return (
      <div className="screen add">
        <header className="topbar">
          <h1 className="screen-title">Hinzufügen</h1>
          <MoreButton />
        </header>
        <p className="lead">Wie kommt das Rezept zu dir?</p>
        <div className="addopts">
          {canImport ? (
            <button
              type="button"
              className="addopt"
              onClick={() => setMode("url")}
            >
              <span className="aicon">
                <Icon name="link" size={28} />
              </span>
              <span className="atxt">
                <b>Aus dem Web</b>
                <small>
                  Link einer Rezeptseite einfügen. Cooking holt Titel, Zutaten
                  und Schritte, übersetzt und rechnet um.
                </small>
              </span>
              <Icon name="next" size={20} />
            </button>
          ) : null}
          <button type="button" className="addopt" onClick={startManual}>
            <span className="aicon">
              <Icon name="edit" size={28} />
            </span>
            <span className="atxt">
              <b>Von Hand</b>
              <small>
                Selber erfassen – für Familienrezepte und eigene Kreationen.
              </small>
            </span>
            <Icon name="next" size={20} />
          </button>
        </div>
      </div>
    );
  }

  if (mode === "url") {
    return (
      <ImportScreen onDraft={startControl} onBack={() => setMode("choose")} />
    );
  }

  return (
    <FormScreen
      key={imported ? "import" : "manual"}
      title={imported ? "Prüfen und speichern" : "Manuell erfassen"}
      sub={
        imported
          ? "Stimmt alles? Du kannst jedes Feld anpassen."
          : "Nur der Titel ist Pflicht, der Rest kann wachsen."
      }
      initial={draft}
      saveLabel="Rezept speichern"
      imported={imported}
      importImages={importImages}
      similar={similar}
      onBack={() => setMode(imported ? "url" : "choose")}
    />
  );
}

type LoadProblem = { kind: "missing" } | { kind: "error"; message: string };

function EditFlow({ id }: { id: number }): ReactElement {
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [problem, setProblem] = useState<LoadProblem | null>(null);

  useEffect(() => {
    let alive = true;
    getRecipe(id)
      .then((loaded) => {
        if (alive) setRecipe(loaded);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setProblem(
          error instanceof ApiError && error.status === 404
            ? { kind: "missing" }
            : { kind: "error", message: messageOf(error) },
        );
      });
    return () => {
      alive = false;
    };
  }, [id]);

  if (problem?.kind === "missing") {
    return (
      <AddScreen
        title="Rezept bearbeiten"
        onBack={() => navigate({ name: "library", query: "" })}
      >
        <EmptyState title="Rezept nicht gefunden">
          Dieses Rezept gibt es nicht (mehr).
        </EmptyState>
      </AddScreen>
    );
  }
  if (recipe === null) {
    if (problem !== null) {
      return (
        <AddScreen
          title="Rezept bearbeiten"
          onBack={() => navigate({ name: "library", query: "" })}
        >
          <EmptyState title="Das Rezept konnte nicht geladen werden">
            {problem.message}
          </EmptyState>
        </AddScreen>
      );
    }
    return (
      <div className="screen flex items-center justify-center">
        <Spinner label="Lädt" />
      </div>
    );
  }
  return (
    <FormScreen
      key={recipe.id}
      id={recipe.id}
      title="Bearbeiten"
      sub={recipe.title}
      initial={draftFromRecipe(recipe)}
      saveLabel="Änderungen speichern"
      existingPhotos={recipe.photos}
      onBack={() => backToRecipe(recipe.id)}
    />
  );
}

interface FormScreenProps {
  /** Undefined for a new recipe, the recipe id in edit mode. */
  id?: number;
  title: string;
  sub?: string;
  initial: Draft;
  saveLabel: string;
  /** The import control step: notices on top of the prefilled form. */
  imported?: boolean;
  importImages?: string[];
  similar?: { id: number; title: string }[];
  existingPhotos?: Photo[];
  onBack: () => void;
}

function FormScreen(props: FormScreenProps): ReactElement {
  const { show } = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SaveConflictError | null>(null);
  const [uploading, setUploading] = useState<{
    index: number;
    total: number;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [photoFailures, setPhotoFailures] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [doneUploads, setDoneUploads] = useState<string[]>([]);
  const [doneDeletes, setDoneDeletes] = useState<number[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const problems = useRef<HTMLDivElement | null>(null);

  // After a failed save the notice is at the top while the save button is in
  // the sticky bar: bring the first problem into view and give it the focus.
  useEffect(() => {
    if (
      error === null &&
      conflict === null &&
      uploadError === null &&
      photoFailures === null
    ) {
      return;
    }
    problems.current?.scrollIntoView?.({ block: "start" });
    problems.current?.focus?.({ preventScroll: true });
  }, [error, conflict, uploadError, photoFailures]);

  const save = async (payload: SavePayload, force: boolean) => {
    setSaving(true);
    setError(null);
    setConflict(null);
    setUploadError(null);
    setPhotoFailures(null);
    try {
      // The first save creates the recipe, every retry updates that one: a
      // second create would conflict with its own title. A retry also stops
      // sending the imported image_urls: the server downloads them on every
      // save and would append the photos a second time (it says only how many
      // failed, not which, so none is retried).
      const targetId = savedId ?? props.id;
      const input =
        savedId === null ? payload.input : { ...payload.input, image_urls: [] };
      const saved =
        targetId === undefined
          ? await createRecipe(input, { force })
          : await updateRecipe(targetId, input);
      setSavedId(saved.id);
      // Photo deletes happen once: a retry must not 404 on one already gone.
      for (const photoId of payload.removePhotoIds) {
        if (doneDeletes.includes(photoId)) continue;
        await deletePhoto(saved.id, photoId);
        setDoneDeletes((current) => [...current, photoId]);
      }
      // A failed photo upload never rolls the recipe back: the message is
      // shown and the form stays open to retry. A retry uploads only the
      // photos that did not make it the first time.
      const failures: string[] = [];
      for (let index = 0; index < payload.newPhotos.length; index++) {
        const photo = payload.newPhotos[index];
        if (doneUploads.includes(photo.key)) continue;
        setUploading({ index: index + 1, total: payload.newPhotos.length });
        try {
          await uploadPhoto(saved.id, toFile(photo));
          setDoneUploads((current) => [...current, photo.key]);
        } catch (uploadErr) {
          failures.push(messageOf(uploadErr));
        }
      }
      // The imported image_urls the server could not load are counted in the
      // answer: say so instead of losing them behind a navigation.
      const failed = saved.photo_failures ?? 0;
      if (failed > 0) {
        setPhotoFailures(
          `${failed} von ${payload.input.image_urls.length} Fotos liessen sich nicht laden.`,
        );
      }
      if (failures.length > 0) {
        setUploadError(failures.join(" "));
        return;
      }
      if (failed > 0) return;
      backToRecipe(saved.id);
      show(
        props.id === undefined
          ? "Rezept gespeichert."
          : "Änderungen gespeichert.",
      );
    } catch (saveErr) {
      if (
        saveErr instanceof SaveConflictError &&
        saveErr.duplicateOf !== undefined
      ) {
        setConflict(saveErr);
      } else if (
        saveErr instanceof SaveConflictError &&
        saveErr.similar !== undefined &&
        saveErr.similar.length > 0
      ) {
        setConflict(saveErr);
      } else {
        setError(messageOf(saveErr));
      }
    } finally {
      setSaving(false);
      setUploading(null);
    }
  };

  const doDelete = async () => {
    if (props.id === undefined) return;
    setDeleting(true);
    try {
      await deleteRecipe(props.id);
      setConfirmDelete(false);
      navigate({ name: "library", query: "" });
      show("Rezept gelöscht.");
    } catch (deleteErr) {
      setConfirmDelete(false);
      setError(messageOf(deleteErr));
    } finally {
      setDeleting(false);
    }
  };

  const similarList = props.similar ?? [];
  const notices = (
    <div ref={problems} tabIndex={-1}>
      {props.imported ? (
        <div className="notice">
          <Icon name="globe" size={20} />
          <div>
            <p>
              {props.initial.translated
                ? "Übersetzt und auf metrische Einheiten umgerechnet – bitte kurz prüfen"
                : "Bitte kurz prüfen"}
            </p>
            {props.initial.sourceUrl === "" ? null : (
              <p>
                <a
                  className="linkbtn"
                  href={props.initial.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Icon name="external" size={14} />
                  Original ansehen
                </a>
              </p>
            )}
          </div>
        </div>
      ) : null}
      {similarList.length > 0 ? (
        <div className="notice warn">
          <Icon name="copy" size={20} />
          <div>
            <p>So etwas Ähnliches gibt es schon in deiner Sammlung:</p>
            <p>
              {similarList.map((entry, index) => (
                <span key={entry.id}>
                  {index > 0 ? " " : null}
                  <Link
                    route={{ name: "recipe", id: entry.id }}
                    className="linkbtn"
                  >
                    «{entry.title}»
                  </Link>
                </span>
              ))}
            </p>
          </div>
        </div>
      ) : null}
      {conflict?.duplicateOf !== undefined ? (
        <div className="notice warn">
          <Icon name="copy" size={20} />
          <div>
            <p>Dieses Rezept hast du schon:</p>
            <p>
              <Link
                route={{ name: "recipe", id: conflict.duplicateOf.id }}
                className="linkbtn"
              >
                {conflict.duplicateOf.title}
              </Link>
            </p>
          </div>
        </div>
      ) : null}
      {conflict?.similar !== undefined && conflict.similar.length > 0 ? (
        <>
          <div className="notice warn">
            <Icon name="copy" size={20} />
            <div>
              <p>Ein Rezept mit diesem Titel gibt es schon:</p>
              <p>
                <Link
                  route={{ name: "recipe", id: conflict.similar[0].id }}
                  className="linkbtn"
                >
                  {conflict.similar[0].title}
                </Link>
              </p>
            </div>
          </div>
          {/* A submit button like the save button: the payload is rebuilt from
              the form's current state on the way out, and the name tells the
              form that this one overrides the conflict. */}
          <Button variant="primary" block type="submit" name="force">
            Trotzdem speichern
          </Button>
        </>
      ) : null}
      {error === null ? null : (
        <div className="notice warn">
          <Icon name="x" size={20} />
          <p>{error}</p>
        </div>
      )}
      {uploadError === null ? null : (
        <div className="notice warn">
          <Icon name="camera" size={20} />
          <div>
            <p>
              Das Rezept ist gespeichert, aber ein Foto konnte nicht hochgeladen
              werden:
            </p>
            <p>{uploadError}</p>
            {savedId === null ? null : (
              <p>
                <Link
                  route={{ name: "recipe", id: savedId }}
                  className="linkbtn"
                >
                  Zum Rezept
                </Link>
              </p>
            )}
          </div>
        </div>
      )}
      {photoFailures === null ? null : (
        <div className="notice warn">
          <Icon name="camera" size={20} />
          <div>
            <p>{photoFailures}</p>
            {savedId === null ? null : (
              <p>
                <Link
                  route={{ name: "recipe", id: savedId }}
                  className="linkbtn"
                >
                  Zum Rezept
                </Link>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <AddScreen title={props.title} sub={props.sub} onBack={props.onBack}>
      <RecipeForm
        initial={props.initial}
        saveLabel={props.saveLabel}
        saving={saving || deleting}
        onSave={(payload, isForced) => void save(payload, isForced)}
        onCancel={props.onBack}
        notices={notices}
        status={
          uploading === null ? null : (
            <p className="hint">
              Foto {uploading.index} von {uploading.total} wird hochgeladen …
            </p>
          )
        }
        footer={
          props.id === undefined ? null : (
            <Button
              variant="ghost"
              className="danger"
              onClick={() => setConfirmDelete(true)}
            >
              <Icon name="trash" size={18} />
              Rezept löschen
            </Button>
          )
        }
        existingPhotos={props.existingPhotos}
        importImages={props.importImages}
      />
      <Sheet
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Rezept löschen?"
      >
        <p>
          «{props.initial.title}» wird endgültig gelöscht. Das lässt sich nicht
          rückgängig machen.
        </p>
        <div className="sheet-actions">
          <Button onClick={() => setConfirmDelete(false)}>Abbrechen</Button>
          <Button
            variant="danger"
            className="mt-0"
            disabled={deleting}
            onClick={() => void doDelete()}
          >
            Löschen
          </Button>
        </div>
      </Sheet>
    </AddScreen>
  );
}

function toFile(photo: NewPhoto): File {
  return new File([photo.blob], photo.name, {
    type: photo.blob.type || "image/jpeg",
  });
}
