// The collection list, shared: the sidebar, the library strip, the collection
// page and the recipe page's collection sheet all read the same list, and every
// mutation refreshes it through reload() (each screen fetching its own copy
// left the sidebar stale).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactElement, ReactNode } from "react";

import { listCollections } from "../api/collections";
import type { Collection } from "../api/types";
import { useAuth } from "./auth";

export interface CollectionsValue {
  /** The collections as of the last load (empty for guests and offline). */
  collections: Collection[];
  /** reload refetches the list: call it after every create/rename/delete. */
  reload: () => void;
}

const CollectionsContext = createContext<CollectionsValue | null>(null);

export function CollectionsProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const { me } = useAuth();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    listCollections()
      .then((list) => {
        if (!cancelled) setCollections(list);
      })
      .catch(() => {
        // Guests and offline: everyone shows no collections until the next reload.
        if (!cancelled) setCollections([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tick, me]);

  const value = useMemo(() => ({ collections, reload }), [collections, reload]);
  return (
    <CollectionsContext.Provider value={value}>
      {children}
    </CollectionsContext.Provider>
  );
}

export function useCollections(): CollectionsValue {
  const value = useContext(CollectionsContext);
  if (value === null)
    throw new Error("useCollections needs a CollectionsProvider");
  return value;
}
