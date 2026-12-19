// The step timer state machine and the mm:ss display.

import {
  expireTimer,
  formatClock,
  initialTimer,
  pauseTimer,
  startTimer,
  timerRemaining,
} from "./timer";

test("formatClock shows mm:ss with padded parts", () => {
  expect(formatClock(0)).toBe("00:00");
  expect(formatClock(1000)).toBe("00:01");
  expect(formatClock(61_000)).toBe("01:01");
  expect(formatClock(300_000)).toBe("05:00");
  // A fraction of a second still shows the second it is in.
  expect(formatClock(299_900)).toBe("05:00");
  expect(formatClock(-5)).toBe("00:00");
});

test("initialTimer holds the full time and counts it down from the end", () => {
  const timer = initialTimer(5);
  expect(timer.running).toBe(false);
  expect(timerRemaining(timer, 0)).toBe(300_000);

  const running = startTimer(timer, 1_000, 5);
  expect(running.endAt).toBe(301_000);
  expect(timerRemaining(running, 61_000)).toBe(240_000);
});

test("pause freezes the remaining time, start resumes it", () => {
  const running = startTimer(initialTimer(5), 0, 5);
  const paused = pauseTimer(running, 60_000);
  expect(paused.running).toBe(false);
  expect(timerRemaining(paused, 999_999)).toBe(240_000);

  const resumed = startTimer(paused, 200_000, 5);
  expect(resumed.endAt).toBe(440_000);
});

test("expireTimer flips a run-out timer to done, and start runs it again", () => {
  const running = startTimer(initialTimer(5), 0, 5);
  expect(expireTimer(running, 299_000)).toBe(running);
  const done = expireTimer(running, 300_000);
  expect(done.done).toBe(true);
  expect(timerRemaining(done, 400_000)).toBe(0);

  const again = startTimer(done, 400_000, 5);
  expect(again.done).toBe(false);
  expect(again.endAt).toBe(700_000);
});
