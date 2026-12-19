// Step timers: the state transitions and the mm:ss display. The remaining
// time is always computed from an end timestamp (Date.now()), never counted
// down tick by tick.

export interface StepTimer {
  running: boolean;
  /** Epoch ms the timer runs out at; only meaningful while running. */
  endAt: number;
  /** Remaining ms while paused or done. */
  remainingMs: number;
  done: boolean;
}

// initialTimer is a fresh timer for a step's minutes, not started yet.
export function initialTimer(minutes: number): StepTimer {
  return {
    running: false,
    endAt: 0,
    remainingMs: minutes * 60_000,
    done: false,
  };
}

// startTimer starts or resumes; a done timer starts over from its full time.
export function startTimer(
  timer: StepTimer,
  now: number,
  minutes: number,
): StepTimer {
  const remainingMs = timer.done ? minutes * 60_000 : timer.remainingMs;
  return { running: true, endAt: now + remainingMs, remainingMs, done: false };
}

// pauseTimer freezes the remaining time at `now`.
export function pauseTimer(timer: StepTimer, now: number): StepTimer {
  return {
    running: false,
    endAt: 0,
    remainingMs: Math.max(0, timer.endAt - now),
    done: false,
  };
}

// expireTimer flips a running timer that has run out to done; it returns the
// same object when nothing changes.
export function expireTimer(timer: StepTimer, now: number): StepTimer {
  if (!timer.running || timer.endAt > now) return timer;
  return { running: false, endAt: 0, remainingMs: 0, done: true };
}

// timerRemaining is the ms left, from the end timestamp while running.
export function timerRemaining(timer: StepTimer, now: number): number {
  return timer.running ? Math.max(0, timer.endAt - now) : timer.remainingMs;
}

// formatClock(91_000) -> "01:31" (mm:ss, minutes kept from the total).
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
