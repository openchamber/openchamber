import { binding } from '../../native.js';
import type { StartupPerformanceDetails } from '../../../contracts/lib/diagnostics/startup-performance.js';
export type { StartupPerformanceDetails } from '../../../contracts/lib/diagnostics/startup-performance.js';

const filter = binding<(phase: string, details: StartupPerformanceDetails) =>
  (StartupPerformanceDetails & { at: number; phase: string }) | null>('frame.event');
export function recordStartupPerformance(phase: string, details: StartupPerformanceDetails = {}) {
  const enabled = process.env.OPENCHAMBER_STARTUP_PERF?.toLowerCase();
  if (enabled !== 'true' && enabled !== '1') return;
  const event = filter(phase, details);
  if (event) console.info('[startup-performance]', event);
}
