// A short beep when a step's timer runs out: WebAudio with no audio file,
// silent where the API is missing. iOS only lets audio start from a gesture,
// so the context is created and resumed in the timer's start tap (armAudio);
// the beep itself is just one short oscillator note.

let context: AudioContext | null = null;

// armAudio creates and resumes the AudioContext. Call it from a tap (the
// timer's start button), never from a timer callback.
export function armAudio(): void {
  try {
    const w = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (Ctor === undefined) return;
    if (context === null) context = new Ctor();
    void context.resume().catch(() => undefined);
  } catch {
    context = null;
  }
}

// beep plays the chime for a finished timer; without an armed context (or a
// browser without WebAudio) it does nothing at all.
export function beep(): void {
  const ctx = context;
  if (ctx === null) return;
  try {
    const now = ctx.currentTime;
    const note = ctx.createOscillator();
    const gain = ctx.createGain();
    note.type = "sine";
    note.frequency.setValueAtTime(880, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    note.connect(gain);
    gain.connect(ctx.destination);
    note.start(now);
    note.stop(now + 0.4);
  } catch {
    // Silent: a chime that cannot play is still a timer that has finished.
  }
}

// resetAudio drops the armed context (tests only): a test's stub must not
// sound into the next one's.
export function resetAudio(): void {
  context = null;
}
