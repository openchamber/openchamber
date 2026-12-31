import { binding } from './native.js';
type Check = { id: string; label: string; status: string; detail: string | null | undefined };
export const describe = binding<<T extends Check>(mode: string, checks: T[], omitStartup?: boolean) => {
  mode: string; checks: T[]; summary: { ready: boolean; failures: number; warnings: number };
  ready: boolean; blockers: string[];
}>('account.tunnelDiagnosis');
export function check<T>(id: string, label: string, ok: boolean, detail: T) {
  return { id, label, status: ok ? 'pass' : 'fail', detail };
}
export const startup = (ok: boolean, detail: string) => check('startup_readiness', 'Provider startup readiness', ok, detail);
export const resolveChecks = 'Resolve provider checks before starting tunnels.';
export function networkCheck(name: string, fallback: string, result: { reachable: boolean; status: number | null; error: string | null }) {
  const detail = result.reachable ? result.status ? `HTTP ${result.status}` : 'Reachable' : result.error || fallback;
  return check('network', `${name} API reachable`, result.reachable, detail);
}
