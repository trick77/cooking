// The API contract, mirrored from the backend JSON (snake_case as sent).
// Every field name here matches the wire format exactly.

export type Season = "spring" | "summer" | "autumn" | "winter";

export interface Photo {
  id: number;
}

export interface Ingredient {
  amount: number | null;
  unit: string;
  name: string;
  note: string;
  section: string;
}

export interface Step {
  text: string;
  timer_min: number | null;
}

export interface CookLogEntry {
  id: number;
  cooked_on: string; // YYYY-MM-DD
  note: string;
}

export interface CollectionRef {
  id: number;
  name: string;
}

export interface Recipe {
  id: number;
  title: string;
  description: string;
  source_url: string;
  translated: boolean;
  cuisine: string;
  servings: number;
  prep_min: number;
  cook_min: number;
  total_min: number;
  seasons: Season[];
  tags: string[];
  rating: number | null;
  last_cooked: string | null; // YYYY-MM-DD
  cooked_count: number;
  photos: Photo[];
  ingredients: Ingredient[];
  steps: Step[];
  collections: CollectionRef[];
  // Only present with a session.
  cook_log?: CookLogEntry[];
}

// SaveResult is the answer of a create/update: the saved recipe plus how many
// of the submitted image_urls could not be loaded (omitted when none did).
export interface SaveResult extends Recipe {
  photo_failures?: number;
}

export interface RecipeCard {
  id: number;
  title: string;
  total_min: number;
  rating: number | null;
  last_cooked: string | null; // YYYY-MM-DD
  cooked_count: number;
  seasons: Season[];
  photo_id: number | null;
}

export interface RecipeInput {
  title: string;
  description: string;
  source_url: string;
  translated: boolean;
  cuisine: string;
  servings: number;
  prep_min: number;
  cook_min: number;
  total_min: number;
  seasons: Season[];
  tags: string[];
  ingredients: Ingredient[];
  steps: Step[];
  image_urls: string[];
}

export interface Me {
  authenticated: boolean;
  name?: string;
  import: boolean;
}

export interface HomeRow {
  key: string;
  title: string;
  recipes: RecipeCard[];
}

export interface Home {
  season: Season;
  rows: HomeRow[];
  recent: RecipeCard[];
}

export interface Collection {
  id: number;
  name: string;
  count: number;
}

export interface ShoppingRecipe {
  id: number;
  title: string;
  servings: number;
}

export interface ShoppingItem {
  key: string;
  name: string;
  amount: number | null;
  unit: string;
  checked: boolean;
  custom_id?: number;
}

export interface ShoppingSection {
  name: string;
  items: ShoppingItem[];
}

export interface Shopping {
  recipes: ShoppingRecipe[];
  sections: ShoppingSection[];
}

export interface ImportResult {
  draft?: RecipeInput;
  duplicate_of?: { id: number; title: string };
  similar?: { id: number; title: string }[];
}

export type RecipeSort = "new" | "cooked" | "rating" | "title";

export interface RecipeQuery {
  q?: string;
  max_minutes?: number;
  cuisine?: string;
  tag?: string;
  season?: Season;
  min_rating?: number;
  collection?: number;
  sort?: RecipeSort;
}
