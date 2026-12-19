// The recipe form: the shared add/edit fields (title, times, cuisine, seasons,
// tags), the ingredient and step rows and the photo strip (import thumbnails,
// existing photos and freshly chosen files). The draft lives here; the page
// gets the built RecipeInput plus the photo work through onSave.

import { useEffect, useId, useRef, useState } from "react";
import type {
  ChangeEvent,
  FormEvent,
  KeyboardEvent,
  ReactElement,
  ReactNode,
} from "react";

import { photoURL } from "../../api/photos";
import { getCuisines, getTags } from "../../api/recipes";
import type {
  Ingredient,
  Photo,
  Recipe,
  RecipeInput,
  Season,
  Step,
} from "../../api/types";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Icon } from "../../components/Icon";
import { amountProblem, AMOUNT_PROBLEM, parseAmount } from "./amount";
import { downscalePhoto, fileProblem } from "./image";

export const SEASONS: {
  key: Season;
  label: string;
  icon: "sprout" | "sun" | "leaf" | "snow";
}[] = [
  { key: "spring", label: "Frühling", icon: "sprout" },
  { key: "summer", label: "Sommer", icon: "sun" },
  { key: "autumn", label: "Herbst", icon: "leaf" },
  { key: "winter", label: "Winter", icon: "snow" },
];

export const DEPARTMENTS = [
  "Gemüse & Früchte",
  "Milchprodukte",
  "Fleisch & Fisch",
  "Brot & Backwaren",
  "Vorrat",
  "Gewürze",
  "Tiefkühl",
  "Getränke",
  "Sonstiges",
];

export interface IngredientRow {
  amount: string;
  unit: string;
  name: string;
  note: string;
  section: string;
}

export interface StepRow {
  text: string;
  timer: string;
}

// Draft is the form state: numbers stay strings while they are typed.
export interface Draft {
  title: string;
  description: string;
  sourceUrl: string;
  translated: boolean;
  cuisine: string;
  servings: string;
  prep: string;
  cook: string;
  total: string;
  totalTouched: boolean;
  seasons: Season[];
  tags: string[];
  ingredients: IngredientRow[];
  steps: StepRow[];
}

export interface NewPhoto {
  key: string;
  name: string;
  blob: Blob;
  preview: string;
}

export interface SavePayload {
  input: RecipeInput;
  newPhotos: NewPhoto[];
  removePhotoIds: number[];
}

function blankIngredient(): IngredientRow {
  return { amount: "", unit: "", name: "", note: "", section: "" };
}

function blankStep(): StepRow {
  return { text: "", timer: "" };
}

function numText(value: number): string {
  return value === 0 ? "" : String(value);
}

function rowAmount(row: IngredientRow): number | null {
  return parseAmount(row.amount);
}

function parseTimer(text: string): number | null {
  const value = text.trim();
  if (value === "") return null;
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes : null;
}

export function emptyDraft(): Draft {
  return {
    title: "",
    description: "",
    sourceUrl: "",
    translated: false,
    cuisine: "",
    servings: "",
    prep: "",
    cook: "",
    total: "",
    totalTouched: false,
    seasons: [],
    tags: [],
    ingredients: [blankIngredient(), blankIngredient(), blankIngredient()],
    steps: [blankStep(), blankStep()],
  };
}

function toRow(ingredient: Ingredient): IngredientRow {
  return {
    amount: ingredient.amount === null ? "" : String(ingredient.amount),
    unit: ingredient.unit,
    name: ingredient.name,
    note: ingredient.note,
    section: ingredient.section,
  };
}

export function draftFromInput(input: RecipeInput): Draft {
  return {
    title: input.title,
    description: input.description,
    sourceUrl: input.source_url,
    translated: input.translated,
    cuisine: input.cuisine,
    servings: numText(input.servings),
    prep: numText(input.prep_min),
    cook: numText(input.cook_min),
    total: numText(input.total_min),
    totalTouched: true,
    seasons: [...input.seasons],
    tags: [...input.tags],
    ingredients:
      input.ingredients.length > 0
        ? input.ingredients.map(toRow)
        : [blankIngredient(), blankIngredient(), blankIngredient()],
    steps:
      input.steps.length > 0
        ? input.steps.map((step: Step) => ({
            text: step.text,
            timer: step.timer_min === null ? "" : String(step.timer_min),
          }))
        : [blankStep(), blankStep()],
  };
}

export function draftFromRecipe(recipe: Recipe): Draft {
  return draftFromInput({
    title: recipe.title,
    description: recipe.description,
    source_url: recipe.source_url,
    translated: recipe.translated,
    cuisine: recipe.cuisine,
    servings: recipe.servings,
    prep_min: recipe.prep_min,
    cook_min: recipe.cook_min,
    total_min: recipe.total_min,
    seasons: recipe.seasons,
    tags: recipe.tags,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    image_urls: [],
  });
}

// buildInput is the wire format for the API: trimmed strings, parsed numbers,
// rows without any content dropped.
export function buildInput(draft: Draft, imageUrls: string[]): RecipeInput {
  return {
    title: draft.title.trim(),
    description: draft.description.trim(),
    source_url: draft.sourceUrl.trim(),
    translated: draft.translated,
    cuisine: draft.cuisine.trim(),
    servings: Number(draft.servings) || 0,
    prep_min: Number(draft.prep) || 0,
    cook_min: Number(draft.cook) || 0,
    total_min: Number(draft.total) || 0,
    seasons: draft.seasons,
    tags: draft.tags,
    ingredients: draft.ingredients
      .filter(
        (row) =>
          row.amount.trim() !== "" ||
          row.unit.trim() !== "" ||
          row.name.trim() !== "" ||
          row.note.trim() !== "" ||
          row.section.trim() !== "",
      )
      .map((row): Ingredient => ({
        amount: rowAmount(row),
        unit: row.unit.trim(),
        name: row.name.trim(),
        note: row.note.trim(),
        section: row.section.trim(),
      })),
    steps: draft.steps
      .filter((row) => row.text.trim() !== "")
      .map((row): Step => ({
        text: row.text.trim(),
        timer_min: parseTimer(row.timer),
      })),
    image_urls: imageUrls,
  };
}

export interface RecipeFormProps {
  initial: Draft;
  saveLabel: string;
  saving: boolean;
  /** onSave hands the payload up; force is "Trotzdem speichern" after a conflict. */
  onSave: (payload: SavePayload, force: boolean) => void;
  onCancel: () => void;
  /** Notices above the form: the import step, conflicts, errors. */
  notices?: ReactNode;
  /** Status line above the action bar, e.g. the photo upload progress. */
  status?: ReactNode;
  /** Extra content above the action bar, e.g. "Rezept löschen". */
  footer?: ReactNode;
  /** Photos already on the server (edit mode). */
  existingPhotos?: Photo[];
  /** Thumbnails of the importer's image_urls, all selected by default. */
  importImages?: string[];
}

export function RecipeForm({
  initial,
  saveLabel,
  saving,
  onSave,
  onCancel,
  notices,
  status,
  footer,
  existingPhotos = [],
  importImages = [],
}: RecipeFormProps): ReactElement {
  const [draft, setDraft] = useState<Draft>(initial);
  const [photos, setPhotos] = useState<NewPhoto[]>([]);
  const [removed, setRemoved] = useState<number[]>([]);
  const [selected, setSelected] = useState<string[]>(importImages);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState(false);
  const [tagText, setTagText] = useState("");
  const [tagIdeas, setTagIdeas] = useState<string[]>([]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const titleInput = useRef<HTMLInputElement | null>(null);
  const amountInputs = useRef<(HTMLInputElement | null)[]>([]);
  const previews = useRef<string[]>([]);
  const photoKey = useRef(0);
  const deptId = useId();
  const cuisineId = useId();

  // Tag and cuisine suggestions are shared vocabulary, loaded once.
  useEffect(() => {
    let alive = true;
    getTags()
      .then((tags) => {
        if (alive) setTagIdeas(tags);
      })
      .catch(() => undefined);
    getCuisines()
      .then((list) => {
        if (alive) setCuisines(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // Object URLs of the photo previews are released on unmount too.
  useEffect(() => {
    return () => {
      for (const url of previews.current) URL.revokeObjectURL(url);
    };
  }, []);

  const patch = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }));
  };

  const setMinutes = (field: "prep" | "cook", value: string) => {
    setDraft((current) => {
      const next: Draft = { ...current, [field]: value };
      if (!current.totalTouched) {
        const sum = (Number(next.prep) || 0) + (Number(next.cook) || 0);
        next.total = numText(sum);
      }
      return next;
    });
  };

  const toggleSeason = (season: Season) => {
    setDraft((current) => ({
      ...current,
      seasons: current.seasons.includes(season)
        ? current.seasons.filter((value) => value !== season)
        : [...current.seasons, season],
    }));
  };

  const addTag = (tag: string) => {
    const value = tag.trim();
    if (value === "") return;
    setDraft((current) =>
      current.tags.includes(value)
        ? current
        : { ...current, tags: [...current.tags, value] },
    );
  };

  const removeTag = (tag: string) => {
    setDraft((current) => ({
      ...current,
      tags: current.tags.filter((value) => value !== tag),
    }));
  };

  const onTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(tagText);
      setTagText("");
    }
  };

  const onTagChange = (value: string) => {
    if (value.includes(",")) {
      for (const part of value.split(",")) addTag(part);
      setTagText("");
      return;
    }
    setTagText(value);
  };

  const updateIngredient = (index: number, change: Partial<IngredientRow>) => {
    setDraft((current) => ({
      ...current,
      ingredients: current.ingredients.map((row, i) =>
        i === index ? { ...row, ...change } : row,
      ),
    }));
  };

  const updateStep = (index: number, change: Partial<StepRow>) => {
    setDraft((current) => ({
      ...current,
      steps: current.steps.map((row, i) =>
        i === index ? { ...row, ...change } : row,
      ),
    }));
  };

  const moveIngredient = (index: number, delta: number) => {
    setDraft((current) => {
      const rows = [...current.ingredients];
      const target = index + delta;
      if (target < 0 || target >= rows.length) return current;
      [rows[index], rows[target]] = [rows[target], rows[index]];
      return { ...current, ingredients: rows };
    });
  };

  const moveStep = (index: number, delta: number) => {
    setDraft((current) => {
      const rows = [...current.steps];
      const target = index + delta;
      if (target < 0 || target >= rows.length) return current;
      [rows[index], rows[target]] = [rows[target], rows[index]];
      return { ...current, steps: rows };
    });
  };

  const addFiles = async (files: File[]) => {
    for (const file of files) {
      const problem = fileProblem(file);
      if (problem !== null) {
        setPhotoError(problem);
        continue;
      }
      try {
        const blob = await downscalePhoto(file);
        const preview = URL.createObjectURL(blob);
        previews.current.push(preview);
        photoKey.current += 1;
        const next: NewPhoto = {
          key: `photo-${photoKey.current}`,
          name: file.name || `foto-${photoKey.current}.jpg`,
          blob,
          preview,
        };
        setPhotos((current) => [...current, next]);
        setPhotoError(null);
      } catch {
        setPhotoError("Ein Foto konnte nicht verarbeitet werden.");
      }
    }
  };

  const onFilesChosen = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void addFiles(files);
  };

  const removeNewPhoto = (key: string) => {
    setPhotos((current) => {
      const gone = current.find((photo) => photo.key === key);
      if (gone) {
        previews.current = previews.current.filter(
          (url) => url !== gone.preview,
        );
        URL.revokeObjectURL(gone.preview);
      }
      return current.filter((photo) => photo.key !== key);
    });
  };

  // focusField scrolls the problem the save stopped on into view and gives it
  // the keyboard: the sticky action bar is at the other end of the screen.
  const focusField = (field: HTMLInputElement | null) => {
    field?.scrollIntoView?.({ block: "center" });
    field?.focus?.({ preventScroll: true });
  };

  // force says this save overrides a conflict: the notices' "Trotzdem speichern"
  // submits the same form, named to be told apart from the save button.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const native = event.nativeEvent;
    const forced =
      native instanceof SubmitEvent &&
      native.submitter?.getAttribute("name") === "force";
    if (draft.title.trim() === "") {
      setTitleError(true);
      focusField(titleInput.current);
      return;
    }
    setTitleError(false);
    // A typed but unconfirmed tag is part of the recipe like any other.
    const pending = tagText.trim();
    const tags =
      pending === "" || draft.tags.includes(pending)
        ? draft.tags
        : [...draft.tags, pending];
    // An amount that is neither empty nor a number stops the save, on the row
    // that holds it.
    const bad = draft.ingredients.findIndex(
      (row) => amountProblem(row.amount) !== null,
    );
    if (bad >= 0) {
      focusField(amountInputs.current[bad]);
      return;
    }
    const imageUrls = importImages.filter((url) => selected.includes(url));
    onSave(
      {
        input: buildInput({ ...draft, tags }, imageUrls),
        newPhotos: photos,
        removePhotoIds: removed,
      },
      forced,
    );
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit(event);
      }}
      onKeyDown={(event) => {
        // Enter saves only from the save button; a text field must not submit
        // the whole form (the tag field has already claimed Enter for itself).
        if (event.key !== "Enter" || event.defaultPrevented) return;
        const el = event.target as HTMLElement | null;
        if (el?.tagName === "TEXTAREA" || el?.tagName === "BUTTON") return;
        event.preventDefault();
      }}
    >
      {notices}
      <div className="form-cols">
        <div className="fcol">
          <h3 className="flabel">Fotos</h3>
          <div className="photos">
            {importImages.map((url, index) => {
              const on = selected.includes(url);
              return (
                <button
                  key={url}
                  type="button"
                  className={on ? "ph on" : "ph"}
                  role="checkbox"
                  aria-checked={on}
                  aria-label={`Bild ${index + 1} übernehmen`}
                  onClick={() =>
                    setSelected((current) =>
                      current.includes(url)
                        ? current.filter((value) => value !== url)
                        : [...current, url],
                    )
                  }
                >
                  <img src={url} alt="" />
                  <i>
                    <Icon name="check" size={14} />
                  </i>
                </button>
              );
            })}
            {existingPhotos
              .filter((photo) => !removed.includes(photo.id))
              .map((photo) => (
                <div key={photo.id} className="ph on">
                  <img
                    src={photoURL(photo.id, "small")}
                    alt="Vorhandenes Foto"
                  />
                  <button
                    type="button"
                    className="absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-black/55 text-white"
                    aria-label="Vorhandenes Foto entfernen"
                    onClick={() =>
                      setRemoved((current) => [...current, photo.id])
                    }
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
              ))}
            {photos.map((photo) => (
              <div key={photo.key} className="ph on">
                <img src={photo.preview} alt="Neues Foto" />
                <button
                  type="button"
                  className="absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-black/55 text-white"
                  aria-label="Neues Foto entfernen"
                  onClick={() => removeNewPhoto(photo.key)}
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ph addph"
              onClick={() => fileInput.current?.click()}
            >
              <Icon name="camera" size={22} />
              <span>Foto</span>
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              hidden
              aria-label="Foto auswählen"
              onChange={onFilesChosen}
            />
          </div>
          {photoError === null ? null : (
            <p className="hint text-[var(--accent)]">{photoError}</p>
          )}

          <label className="field">
            <span>Titel</span>
            <input
              ref={titleInput}
              className="input"
              type="text"
              value={draft.title}
              placeholder="z. B. Grossmutters Apfelwähe"
              aria-invalid={titleError}
              onChange={(event) => patch({ title: event.target.value })}
            />
          </label>
          {titleError ? (
            <p className="-mt-2.5 mb-3.5 text-[13px] font-semibold text-[var(--accent)]">
              Bitte gib einen Titel ein.
            </p>
          ) : null}

          <label className="field">
            <span>Beschreibung</span>
            <textarea
              className="input"
              rows={3}
              value={draft.description}
              placeholder="Was macht das Rezept besonders?"
              onChange={(event) => patch({ description: event.target.value })}
            />
          </label>

          <div className="frow">
            <label className="field">
              <span>Vorbereitung</span>
              <div className="unit">
                <input
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  aria-label="Vorbereitung"
                  value={draft.prep}
                  onChange={(event) => setMinutes("prep", event.target.value)}
                />
                <i>Min.</i>
              </div>
            </label>
            <label className="field">
              <span>Kochen</span>
              <div className="unit">
                <input
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  aria-label="Kochen"
                  value={draft.cook}
                  onChange={(event) => setMinutes("cook", event.target.value)}
                />
                <i>Min.</i>
              </div>
            </label>
            <label className="field">
              <span>Total</span>
              <div className="unit">
                <input
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  aria-label="Total"
                  value={draft.total}
                  onChange={(event) =>
                    patch({ total: event.target.value, totalTouched: true })
                  }
                />
                <i>Min.</i>
              </div>
            </label>
          </div>

          <div className="frow two">
            <label className="field">
              <span>Portionen</span>
              <input
                className="input"
                type="number"
                inputMode="numeric"
                min={1}
                value={draft.servings}
                onChange={(event) => patch({ servings: event.target.value })}
              />
            </label>
            <label className="field">
              <span>Küche</span>
              <input
                className="input"
                type="text"
                list={cuisineId}
                value={draft.cuisine}
                placeholder="z. B. Schweizer"
                onChange={(event) => patch({ cuisine: event.target.value })}
              />
            </label>
          </div>
          <datalist id={cuisineId}>
            {cuisines.map((cuisine) => (
              <option key={cuisine} value={cuisine} />
            ))}
          </datalist>

          <label className="field">
            <span>Quelle</span>
            <div className="srcfield">
              <Icon name="link" size={18} />
              <input
                className="input"
                type="url"
                inputMode="url"
                autoComplete="url"
                value={draft.sourceUrl}
                placeholder="https://…"
                onChange={(event) => patch({ sourceUrl: event.target.value })}
              />
            </div>
          </label>

          <h3 className="flabel">Saison</h3>
          <div className="wrapchips">
            {SEASONS.map((season) => (
              <Chip
                key={season.key}
                small
                on={draft.seasons.includes(season.key)}
                aria-pressed={draft.seasons.includes(season.key)}
                onClick={() => toggleSeason(season.key)}
              >
                <Icon name={season.icon} size={15} />
                {season.label}
              </Chip>
            ))}
          </div>
          {draft.seasons.length === 0 ? (
            <p className="hint">
              Keine Saison gewählt – das Rezept ist ganzjährig.
            </p>
          ) : null}

          <h3 className="flabel">Tags</h3>
          <div className="wrapchips">
            {draft.tags.map((tag) => (
              <Chip key={tag} small on onClick={() => removeTag(tag)}>
                {tag}
                <Icon name="x" size={14} />
              </Chip>
            ))}
          </div>
          <label className="field">
            <span>Tag hinzufügen</span>
            <input
              className="input"
              type="text"
              value={tagText}
              placeholder="Tag tippen, Enter oder Komma fügt hinzu"
              onChange={(event) => onTagChange(event.target.value)}
              onKeyDown={onTagKeyDown}
            />
          </label>
          {tagIdeas.filter((idea) => !draft.tags.includes(idea)).length > 0 ? (
            <div className="wrapchips">
              {tagIdeas
                .filter((idea) => !draft.tags.includes(idea))
                .map((idea) => (
                  <Chip key={idea} small onClick={() => addTag(idea)}>
                    <Icon name="plus" size={14} />
                    {idea}
                  </Chip>
                ))}
            </div>
          ) : null}
        </div>

        <div className="fcol">
          <h3 className="flabel">Zutaten</h3>
          <datalist id={deptId}>
            {DEPARTMENTS.map((department) => (
              <option key={department} value={department} />
            ))}
          </datalist>
          <div className="irows">
            {draft.ingredients.map((row, index) => (
              <div className="irow" key={index}>
                <div className="frow">
                  <input
                    ref={(el) => {
                      amountInputs.current[index] = el;
                    }}
                    className={
                      amountProblem(row.amount) === null
                        ? "input"
                        : "input invalid"
                    }
                    type="text"
                    inputMode="text"
                    value={row.amount}
                    placeholder="Menge"
                    aria-label={`Menge der Zutat ${index + 1}`}
                    aria-invalid={amountProblem(row.amount) !== null}
                    onChange={(event) =>
                      updateIngredient(index, { amount: event.target.value })
                    }
                  />
                  <input
                    className="input"
                    type="text"
                    value={row.unit}
                    placeholder="Einheit"
                    aria-label={`Einheit der Zutat ${index + 1}`}
                    onChange={(event) =>
                      updateIngredient(index, { unit: event.target.value })
                    }
                  />
                  <input
                    className="input"
                    type="text"
                    value={row.name}
                    placeholder="Zutat"
                    aria-label={`Name der Zutat ${index + 1}`}
                    onChange={(event) =>
                      updateIngredient(index, { name: event.target.value })
                    }
                  />
                </div>
                <div className="frow two mt-2">
                  <input
                    className="input"
                    type="text"
                    value={row.note}
                    placeholder="Notiz (optional)"
                    aria-label={`Notiz zur Zutat ${index + 1}`}
                    onChange={(event) =>
                      updateIngredient(index, { note: event.target.value })
                    }
                  />
                  <input
                    className="input"
                    type="text"
                    value={row.section}
                    placeholder="Abteilung"
                    aria-label={`Abteilung der Zutat ${index + 1}`}
                    list={deptId}
                    onChange={(event) =>
                      updateIngredient(index, { section: event.target.value })
                    }
                  />
                </div>
                {amountProblem(row.amount) === null ? null : (
                  <p className="hint text-[var(--accent)]">{AMOUNT_PROBLEM}</p>
                )}
                <RowButtons
                  label={`Zutat ${index + 1}`}
                  first={index === 0}
                  last={index === draft.ingredients.length - 1}
                  onMove={(delta) => moveIngredient(index, delta)}
                  onRemove={() =>
                    setDraft((current) => ({
                      ...current,
                      ingredients: current.ingredients.filter(
                        (_, i) => i !== index,
                      ),
                    }))
                  }
                />
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setDraft((current) => ({
                ...current,
                ingredients: [...current.ingredients, blankIngredient()],
              }))
            }
          >
            <Icon name="plus" size={18} />
            Zutat
          </Button>

          <h3 className="flabel">Schritte</h3>
          <div className="srows">
            {draft.steps.map((row, index) => (
              <div className="srow" key={index}>
                <span className="num">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <textarea
                    className="input"
                    rows={3}
                    value={row.text}
                    placeholder="Was ist zu tun?"
                    aria-label={`Schritt ${index + 1}`}
                    onChange={(event) =>
                      updateStep(index, { text: event.target.value })
                    }
                  />
                  <div className="mt-2 flex items-end gap-2">
                    <div className="unit flex-1">
                      <input
                        className="input"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={row.timer}
                        placeholder="Timer"
                        aria-label={`Timer für Schritt ${index + 1}`}
                        onChange={(event) =>
                          updateStep(index, { timer: event.target.value })
                        }
                      />
                      <i>Min.</i>
                    </div>
                    <RowButtons
                      label={`Schritt ${index + 1}`}
                      first={index === 0}
                      last={index === draft.steps.length - 1}
                      onMove={(delta) => moveStep(index, delta)}
                      onRemove={() =>
                        setDraft((current) => ({
                          ...current,
                          steps: current.steps.filter((_, i) => i !== index),
                        }))
                      }
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setDraft((current) => ({
                ...current,
                steps: [...current.steps, blankStep()],
              }))
            }
          >
            <Icon name="plus" size={18} />
            Schritt
          </Button>
        </div>
      </div>

      {footer}
      {status}
      <div className="actionbar">
        <Button onClick={onCancel}>
          <span>Abbrechen</span>
        </Button>
        <Button variant="primary" grow type="submit" disabled={saving}>
          <Icon name="check" size={20} />
          <span>{saving ? "Speichert …" : saveLabel}</span>
        </Button>
      </div>
    </form>
  );
}

// RowButtons are the small move/remove controls of an ingredient or step row.
function RowButtons({
  label,
  first,
  last,
  onMove,
  onRemove,
}: {
  label: string;
  first: boolean;
  last: boolean;
  onMove: (delta: number) => void;
  onRemove: () => void;
}): ReactElement {
  return (
    <div className="mt-2 flex justify-end gap-1">
      <button
        type="button"
        className="grid h-9 w-9 place-items-center rounded-xl text-[var(--muted)] disabled:opacity-40"
        aria-label={`${label} nach oben`}
        disabled={first}
        onClick={() => onMove(-1)}
      >
        <Icon name="back" size={18} className="rotate-90" />
      </button>
      <button
        type="button"
        className="grid h-9 w-9 place-items-center rounded-xl text-[var(--muted)] disabled:opacity-40"
        aria-label={`${label} nach unten`}
        disabled={last}
        onClick={() => onMove(1)}
      >
        <Icon name="next" size={18} className="rotate-90" />
      </button>
      <button
        type="button"
        className="grid h-9 w-9 place-items-center rounded-xl text-[var(--muted)]"
        aria-label={`${label} entfernen`}
        onClick={onRemove}
      >
        <Icon name="trash" size={18} />
      </button>
    </div>
  );
}
