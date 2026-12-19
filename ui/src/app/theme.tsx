// Theme: the display mode (system | light | dark), persisted in localStorage,
// applied as data-theme on <html>, with <meta name="theme-color"> kept in sync.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactElement, ReactNode } from "react";

import { useMediaQuery } from "./media";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "cooking-theme";

const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#FAF3E8",
  dark: "#18120F",
};

export interface ThemeValue {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

function readStoredMode(): ThemeMode {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (value === "system" || value === "light" || value === "dark")
      return value;
  } catch {
    // Blocked storage: fall through to the default.
  }
  return "system";
}

export function ThemeProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const [mode, setModeState] = useState<ThemeMode>(() => readStoredMode());
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");
  const resolved: ResolvedTheme =
    mode === "system" ? (prefersDark ? "dark" : "light") : mode;

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Blocked storage: the choice then lives for this session only.
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta instanceof HTMLMetaElement) meta.content = THEME_COLORS[resolved];
  }, [resolved]);

  const value = useMemo(
    () => ({ mode, resolved, setMode }),
    [mode, resolved, setMode],
  );
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (value === null) throw new Error("useTheme needs a ThemeProvider");
  return value;
}
