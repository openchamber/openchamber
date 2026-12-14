export type AppEffectsState = { id: string; kind: "app" | "runtime"; backgroundWorkEnabled: boolean };

export const appEffectsStates: readonly AppEffectsState[] = [
  { id: "app-effects-background", kind: "app", backgroundWorkEnabled: true },
  { id: "app-effects-foreground", kind: "app", backgroundWorkEnabled: false },
  { id: "app-effects-runtime-only", kind: "runtime", backgroundWorkEnabled: true },
];
