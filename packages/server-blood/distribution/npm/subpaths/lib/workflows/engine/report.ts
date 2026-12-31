import { binding } from '../../../native.js';
import { escapeAttribute } from '../../dispatch-results/runtime.js';
import type * as API from '../../../../contracts/lib/workflows/engine/report.js';
import type { WorkflowRun } from '../store.js';

const cut = binding<typeof API.truncate>('workflowRun.truncate');
export const truncate: typeof API.truncate = (text, limit) => cut(text, limit);
const lighten = binding<typeof API.lightenWorkflowRun>('workflowRun.lighten');
export const lightenWorkflowRun: typeof API.lightenWorkflowRun = run => lighten(run);
const summary = binding<typeof API.summarizeRun>('workflowRun.summary');
const report = binding<(run: WorkflowRun, escape: typeof escapeAttribute) => string>('workflowRun.report');
export const summarizeRun: typeof API.summarizeRun = run => summary(run);
export const reportText: typeof API.reportText = run => report(run, escapeAttribute);
