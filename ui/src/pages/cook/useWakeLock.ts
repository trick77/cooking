// useWakeLock keeps the screen on while the cook mode is open. It asks for a
// screen wake lock on mount and again when the tab becomes visible, releases
// on unmount, and reports whether a lock is actually held (the "Bildschirm
// bleibt an" badge). Unsupported or rejected requests stay silent.

import { useEffect, useState } from "react";

export function useWakeLock(): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    const wakeLock: WakeLock | undefined = navigator.wakeLock;
    if (wakeLock === undefined) return;

    let sentinel: WakeLockSentinel | null = null;
    let disposed = false;

    const acquire = (): void => {
      wakeLock
        .request("screen")
        .then((next) => {
          if (disposed) {
            void next.release().catch(() => {});
            return;
          }
          sentinel = next;
          setHeld(true);
        })
        .catch(() => {
          // Denied or unsupported: no lock, no badge, no error.
        });
    };

    acquire();

    const onVisibilityChange = (): void => {
      if (document.visibilityState === "hidden") {
        // The browser drops the lock when the page goes away.
        setHeld(false);
        return;
      }
      void sentinel?.release().catch(() => {});
      sentinel = null;
      acquire();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      const active = sentinel;
      sentinel = null;
      if (active !== null) void active.release().catch(() => {});
    };
  }, []);

  return held;
}
