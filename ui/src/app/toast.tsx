// Toast: the mock's small transient message at the bottom (.toast).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactElement, ReactNode } from "react";

export interface ToastValue {
  show: (text: string) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

const TOAST_MS = 2600;

export function ToastProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const show = useCallback((next: string) => {
    setText(next);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setText(null), TOAST_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  const value = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={text === null ? "toast" : "toast show"} role="status">
        {text}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const value = useContext(ToastContext);
  if (value === null) throw new Error("useToast needs a ToastProvider");
  return value;
}
