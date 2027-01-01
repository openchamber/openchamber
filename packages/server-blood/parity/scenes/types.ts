// Format of parity scenes. See git-parity-notes/SPEC.md.
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type Step = {
  method?: string; path?: string;
  query?: Record<string, string>; body?: Json; raw?: string; type?: string; headers?: Record<string, string>;
  who?: 'owner' | 'none' | 'device' | 'hub';
  sh?: string;
  start?: string;
  join?: string;
  until?: { field: string; in: Json[] };
  keep?: Record<string, string>;
};
export type Scene = { id: string; repo: string; steps: Step[]; open?: false; live?: true };
export type CanonEntry = { repo: string; before?: Step[]; query?: Record<string, string>; body?: Json };
export type Canon = Record<string, CanonEntry>;
