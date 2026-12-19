-- Cooking's schema. Times are INTEGER unix milliseconds; dates (cooked_on) are TEXT as YYYY-MM-DD. Every child table
-- cascades with its recipe.

-- A recipe with its metadata; the JSON shape is defined in internal/recipes.
CREATE TABLE recipes (
    id          INTEGER PRIMARY KEY,
    title       TEXT    NOT NULL,
    title_norm  TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    source_url  TEXT    NOT NULL DEFAULT '',
    source_norm TEXT    NOT NULL DEFAULT '',
    cuisine     TEXT    NOT NULL DEFAULT '',
    servings    INTEGER NOT NULL DEFAULT 4,
    prep_min    INTEGER NOT NULL DEFAULT 0,
    cook_min    INTEGER NOT NULL DEFAULT 0,
    total_min   INTEGER NOT NULL DEFAULT 0,
    seasons     INTEGER NOT NULL DEFAULT 0,  -- 4-bit mask: spring=1, summer=2, autumn=4, winter=8; 0 = all year
    rating      INTEGER CHECK (rating BETWEEN 1 AND 5),
    translated  INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
) STRICT;

-- One source URL belongs to one recipe at most; an empty source is no source at all.
CREATE UNIQUE INDEX recipes_source_norm ON recipes(source_norm) WHERE source_norm <> '';

CREATE TABLE ingredients (
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position  INTEGER NOT NULL,
    amount    REAL,
    unit      TEXT NOT NULL DEFAULT '',
    name      TEXT NOT NULL,
    note      TEXT NOT NULL DEFAULT '',
    section   TEXT NOT NULL DEFAULT '',      -- department for the shopping list
    PRIMARY KEY (recipe_id, position)
) STRICT;

CREATE TABLE steps (
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position  INTEGER NOT NULL,
    text      TEXT NOT NULL,
    timer_min INTEGER,
    PRIMARY KEY (recipe_id, position)
) STRICT;

CREATE TABLE photos (
    -- AUTOINCREMENT: photo ids are served with an immutable cache, so a deleted id must never come back.
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id  INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position   INTEGER NOT NULL,
    created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX photos_recipe ON photos(recipe_id, position);

CREATE TABLE recipe_tags (
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    tag       TEXT NOT NULL,
    PRIMARY KEY (recipe_id, tag)
) STRICT;

CREATE TABLE collections (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL
) STRICT;

CREATE TABLE collection_recipes (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    recipe_id     INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    PRIMARY KEY (collection_id, recipe_id)
) STRICT;
CREATE INDEX collection_recipes_recipe ON collection_recipes(recipe_id);

CREATE TABLE cook_log (
    id        INTEGER PRIMARY KEY,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    cooked_on TEXT NOT NULL,                 -- date as YYYY-MM-DD
    note      TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX cook_log_recipe ON cook_log(recipe_id);

CREATE TABLE shopping_recipes (
    recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
    servings  INTEGER NOT NULL               -- chosen servings, scales the ingredients
) STRICT;

CREATE TABLE shopping_custom (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL
) STRICT;

CREATE TABLE shopping_checked (
    key TEXT PRIMARY KEY                     -- a shopping item's key; the row's presence means checked
) STRICT;

-- Full-text index over a recipe's searchable text; internal/recipes rewrites a recipe's row inside the same
-- transaction as the recipe write, so it never drifts. rowid = recipes.id.
CREATE VIRTUAL TABLE recipes_fts USING fts5(
    title,
    description,
    ingredients,
    steps,
    tags,
    cuisine,
    tokenize = 'unicode61 remove_diacritics 2'
);
