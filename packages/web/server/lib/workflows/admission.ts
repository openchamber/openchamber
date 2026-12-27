import { CAP_CARD } from '../budgets/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { createWorkflowRuntime } from './runtime.js';

type Runtime = ReturnType<typeof createWorkflowRuntime>;
export type RefuseRun = (directory: string | null | undefined) => Promise<string | null>;

const SETTINGS_CARD = new RegExp(`^export const meta = \\{ name: '(?:turn-on-landing|${CAP_CARD})'`);
const isSettingsCard = (script: string) => SETTINGS_CARD.test(script) && !/\bagent\s*\(/.test(script);

export const admitRuns = (runtime: Runtime, refuseRun?: RefuseRun): Runtime => {
  if (!refuseRun) return runtime;
  const admit = async (directory: string | null | undefined) => {
    const refusal = await refuseRun(directory);
    if (refusal) throw new OpenChamberControlError(refusal, 429);
  };
  const admitKnown = async (runId: Parameters<Runtime['detail']>[0]['runId']) => {
    const { script, directory } = await runtime.detail({ runId });
    if (!isSettingsCard(script)) await admit(directory);
  };
  return {
    ...runtime,
    executeAction: async (action, input, scope) => {
      if (action === 'workflow.run') await admit(scope.directory);
      return runtime.executeAction(action, input, scope);
    },
    approve: async (input) => {
      await admitKnown(input.runId);
      return runtime.approve(input);
    },
    rerun: async (input) => {
      await admitKnown(input.runId);
      return runtime.rerun(input);
    },
    startSaved: async (input) => {
      await admit(input.directory);
      return runtime.startSaved(input);
    },
    startTriggered: async (input) => {
      await admit(input.directory);
      return runtime.startTriggered(input);
    },
  };
};
