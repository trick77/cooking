// Shell is the app frame: tab bar on the phone, sidebar from 768 px (wide one
// with the "Sammlungen" section from 1100 px), the "Mehr" sheet (account,
// theme, "Zum Home-Bildschirm"), and full-screen rendering for the cook route.
// Pages add MoreButton to their header on the phone (useShell().openMore()).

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

import type { Collection, Me } from "../api/types";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { Segmented } from "../components/Segmented";
import { useAuth } from "./auth";
import { useCollections } from "./collections";
import { DESKTOP_QUERY, useMediaQuery, WIDE_QUERY } from "./media";
import { historyKey, Link, NAVIGATE_EVENT, useRoute } from "./routing";
import type { Route } from "./routing";
import { useTheme } from "./theme";
import type { ThemeMode } from "./theme";

export interface ShellValue {
  /** Opens the "Mehr" sheet (theme, account, install). */
  openMore: () => void;
}

const ShellContext = createContext<ShellValue | null>(null);

export function useShell(): ShellValue {
  const value = useContext(ShellContext);
  if (value === null) throw new Error("useShell needs a Shell");
  return value;
}

interface TabDef {
  key: string;
  route: Route;
  label: string;
  icon: IconName;
  lockedForGuests?: boolean;
}

// Tabs in order: Heute, Rezepte, Hinzufügen (raised), Einkauf. Guests get a
// lock badge on Hinzufügen and Einkauf.
const TABS: TabDef[] = [
  { key: "home", route: { name: "home" }, label: "Heute", icon: "pot" },
  {
    key: "library",
    route: { name: "library", query: "" },
    label: "Rezepte",
    icon: "book",
  },
  {
    key: "new",
    route: { name: "new" },
    label: "Hinzufügen",
    icon: "plus",
    lockedForGuests: true,
  },
  {
    key: "shopping",
    route: { name: "shopping" },
    label: "Einkauf",
    icon: "cart",
    lockedForGuests: true,
  },
];

const ACTIVE_TAB: Record<Route["name"], string | null> = {
  home: "home",
  library: "library",
  recipe: "library",
  collection: "library",
  new: "new",
  edit: "new",
  cook: null,
  shopping: "shopping",
};

function nameInitial(name: string | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed === "" ? "?" : trimmed[0].toUpperCase();
}

function LockBadge({ narrow }: { narrow: boolean }): ReactElement {
  return (
    <i className={narrow ? "tlock" : "slock"} title="Nur mit Anmeldung">
      <Icon name="lock" size={narrow ? 10 : 12} />
    </i>
  );
}

function TabBar({
  activeKey,
  guest,
}: {
  activeKey: string | null;
  guest: boolean;
}): ReactElement {
  return (
    <nav className="tabbar">
      {TABS.map((tab) => {
        const locked = guest && tab.lockedForGuests === true;
        const on = tab.key === activeKey ? " on" : "";
        if (tab.key === "new") {
          return (
            <Link key={tab.key} route={tab.route} className={`tab add${on}`}>
              <span className="plus">
                <Icon name="plus" size={24} />
              </span>
              <span>{tab.label}</span>
              {locked ? <LockBadge narrow /> : null}
            </Link>
          );
        }
        return (
          <Link key={tab.key} route={tab.route} className={`tab${on}`}>
            <Icon name={tab.icon} size={24} />
            <span>{tab.label}</span>
            {locked ? <LockBadge narrow /> : null}
          </Link>
        );
      })}
    </nav>
  );
}

function Sidebar({
  activeKey,
  guest,
  collections,
  wide,
  onMore,
}: {
  activeKey: string | null;
  guest: boolean;
  collections: Collection[];
  wide: boolean;
  onMore: () => void;
}): ReactElement {
  const { me } = useAuth();
  return (
    <nav className="sidebar">
      <div className="brand">
        <span className="logo">
          <Icon name="pot" size={22} />
        </span>
        <b className="only-wide">Cooking</b>
      </div>
      {TABS.map((tab) => {
        const locked = guest && tab.lockedForGuests === true;
        return (
          <Link
            key={tab.key}
            route={tab.route}
            className={tab.key === activeKey ? "side-item on" : "side-item"}
          >
            <Icon name={tab.icon} size={24} />
            <span>{tab.label}</span>
            {locked ? <LockBadge narrow={false} /> : null}
          </Link>
        );
      })}
      {wide ? (
        <>
          <div className="side-sec only-wide">Sammlungen</div>
          {collections.map((collection) => (
            <Link
              key={collection.id}
              route={{ name: "collection", id: collection.id }}
              className="side-col only-wide"
            >
              <Icon name="folder" size={18} />
              <span>{collection.name}</span>
              <small>{collection.count}</small>
            </Link>
          ))}
        </>
      ) : null}
      <div className="spacer" />
      <button type="button" className="side-item side-more" onClick={onMore}>
        {me?.authenticated ? (
          <>
            <span className="avatar sm">{nameInitial(me.name)}</span>
            <span>{me.name}</span>
          </>
        ) : (
          <>
            <Icon name="user" size={24} />
            <span>Anmelden</span>
          </>
        )}
      </button>
    </nav>
  );
}

function MoreSheetContent({
  onA2HS,
  onClose,
}: {
  onA2HS: () => void;
  onClose: () => void;
}): ReactElement {
  const { me, login, logout } = useAuth();
  const { mode, setMode } = useTheme();
  return (
    <>
      {me?.authenticated ? (
        <>
          <div className="acct">
            <span className="avatar big">{nameInitial(me.name)}</span>
            <div>
              <b>{me.name}</b>
              <small>Angemeldet</small>
            </div>
          </div>
          <Button
            block
            onClick={() => {
              void logout();
              onClose();
            }}
          >
            <Icon name="logout" size={20} />
            Abmelden
          </Button>
        </>
      ) : (
        <>
          <div className="acct">
            <span className="avatar big ghost">
              <Icon name="user" size={26} />
            </span>
            <div>
              <b>Du liest als Gast</b>
              <small>
                Rezepte ansehen, suchen und filtern geht ohne Konto.
              </small>
            </div>
          </div>
          <Button variant="primary" block onClick={login}>
            Anmelden
          </Button>
        </>
      )}
      <h3 className="flabel">Darstellung</h3>
      <Segmented<ThemeMode>
        label="Darstellung"
        value={mode}
        onChange={setMode}
        options={[
          { value: "system", label: "Automatisch" },
          { value: "light", label: "Hell", icon: "sun" },
          { value: "dark", label: "Dunkel", icon: "moon" },
        ]}
      />
      <h3 className="flabel">App</h3>
      <button type="button" className="listbtn" onClick={onA2HS}>
        <span className="aicon sm">
          <Icon name="homeadd" size={22} />
        </span>
        <span>
          <b>Zum Home-Bildschirm hinzufügen</b>
          <small>Cooking wie eine App starten, ohne Adressleiste</small>
        </span>
        <Icon name="next" size={18} />
      </button>
      <p className="fine">Cooking</p>
    </>
  );
}

function A2HSSheetContent({ onClose }: { onClose: () => void }): ReactElement {
  return (
    <>
      <div className="a2hs-icon">
        <span className="appicon">
          <Icon name="pot" size={34} />
        </span>
        <b>Cooking</b>
      </div>
      <p className="lead">
        So landet Cooking auf deinem iPhone oder iPad neben den anderen Apps:
      </p>
      <ol className="a2hs">
        <li>
          <span className="aicon sm">
            <Icon name="share" size={22} />
          </span>
          <p>
            Tippe in Safari auf das <b>Teilen-Symbol</b>.
          </p>
        </li>
        <li>
          <span className="aicon sm">
            <Icon name="homeadd" size={22} />
          </span>
          <p>
            Scrolle nach unten und wähle <b>«Zum Home-Bildschirm»</b>.
          </p>
        </li>
        <li>
          <span className="aicon sm">
            <Icon name="check" size={22} />
          </span>
          <p>
            Bestätige mit <b>«Hinzufügen»</b>. Fertig.
          </p>
        </li>
      </ol>
      <Button variant="primary" block onClick={onClose}>
        Verstanden
      </Button>
    </>
  );
}

// MoreButton goes into a page header on the phone: avatar initial when logged
// in, "Anmelden" for guests; either opens the "Mehr" sheet.
export function MoreButton(): ReactElement {
  const { me } = useAuth();
  const { openMore } = useShell();
  return me?.authenticated ? (
    <button
      type="button"
      className="avatar only-phone"
      aria-label="Mehr"
      onClick={openMore}
    >
      {nameInitial(me.name)}
    </button>
  ) : (
    <button
      type="button"
      className="btn sm ghost only-phone"
      onClick={openMore}
    >
      <Icon name="user" size={18} />
      Anmelden
    </button>
  );
}

function isGuest(me: Me | null): boolean {
  return !(me?.authenticated ?? false);
}

export function Shell({ children }: { children: ReactNode }): ReactElement {
  const route = useRoute();
  const { me } = useAuth();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const wide = useMediaQuery(WIDE_QUERY);
  const [moreView, setMoreView] = useState<"more" | "a2hs" | null>(null);
  const { collections } = useCollections();

  const openMore = useCallback(() => setMoreView("more"), []);
  const closeMore = useCallback(() => setMoreView(null), []);
  const shellValue = useMemo(() => ({ openMore }), [openMore]);

  // The view is the only scroll container: a page opened from a scrolled list
  // starts at the top, while back/forward returns to where the reader was. The
  // returning page fetches its data after the pop, so the restore waits until
  // the target is scrollable at all (an earlier assignment would be clamped
  // away and then remembered as 0).
  const view = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = view.current;
    if (el === null) return;
    const positions = new Map<string, number>();
    let restore: number | null = null;
    const remember = () => {
      positions.set(historyKey(), el.scrollTop);
    };
    const tryRestore = () => {
      if (restore === null) return;
      const target = restore;
      if (target === 0) {
        el.scrollTop = 0;
        restore = null;
        return;
      }
      if (el.scrollHeight - el.clientHeight >= target) {
        el.scrollTop = target;
        restore = null;
      }
    };
    const onNavigate = () => {
      remember();
      restore = null;
      el.scrollTop = 0;
    };
    const onPop = () => {
      restore = positions.get(historyKey()) ?? 0;
      tryRestore();
    };
    const onScroll = () => {
      if (restore !== null) {
        if (el.scrollTop === restore) return; // our own restore landing
        restore = null; // the reader took over: stop retrying
      }
      remember();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener(NAVIGATE_EVENT, onNavigate);
    window.addEventListener("popstate", onPop);
    // Content grows after the pop and the view resizes with the window: both
    // retry the restore until it fits.
    const mutations = new MutationObserver(tryRestore);
    mutations.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    let sizes: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      sizes = new ResizeObserver(tryRestore);
      sizes.observe(el);
    }
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener(NAVIGATE_EVENT, onNavigate);
      window.removeEventListener("popstate", onPop);
      mutations.disconnect();
      sizes?.disconnect();
    };
  }, []);

  const cook = route.name === "cook";
  const activeKey = ACTIVE_TAB[route.name];
  const guest = isGuest(me);

  return (
    <ShellContext.Provider value={shellValue}>
      <div className="app">
        {desktop && !cook ? (
          <Sidebar
            activeKey={activeKey}
            guest={guest}
            collections={wide ? collections : []}
            wide={wide}
            onMore={openMore}
          />
        ) : null}
        <div className="main">
          <main className="view" ref={view}>
            {children}
          </main>
          {!desktop && !cook ? (
            <TabBar activeKey={activeKey} guest={guest} />
          ) : null}
        </div>
      </div>
      <Sheet
        open={moreView !== null}
        onClose={closeMore}
        title={moreView === "a2hs" ? "Zum Home-Bildschirm" : "Mehr"}
      >
        {moreView === "a2hs" ? (
          <A2HSSheetContent onClose={closeMore} />
        ) : (
          <MoreSheetContent
            onA2HS={() => setMoreView("a2hs")}
            onClose={closeMore}
          />
        )}
      </Sheet>
    </ShellContext.Provider>
  );
}
