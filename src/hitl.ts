export type ExpectedState =
  | { type: "url_includes"; value: string }
  | { type: "selector_present"; value: string }
  | { type: "custom"; value: string };

export type HitlPause = {
  token: string;
  reason: string;
  expected?: ExpectedState;
  pausedAt: string;
};

export type HITL = {
  isPaused: () => boolean;
  current: () => HitlPause | null;
  pause: (reason: string, expected?: ExpectedState) => HitlPause;
  resume: (token: string) => { resumed: true } | { resumed: false; error: string };
};

export function createHITL(): HITL {
  let state: HitlPause | null = null;

  return {
    isPaused: () => state !== null,
    current: () => state,
    pause: (reason, expected) => {
      if (state) return state;
      state = {
        token: crypto.randomUUID(),
        reason,
        expected,
        pausedAt: new Date().toISOString(),
      };
      return state;
    },
    resume: (token) => {
      if (!state) return { resumed: false, error: "Not paused" };
      if (state.token !== token) return { resumed: false, error: "Invalid token" };
      state = null;
      return { resumed: true };
    },
  };
}

