import type { MagicPromptSnapshot } from '@/lib/magicPrompts';
import { openParallelComposer } from '@/lib/multirun/openParallelComposer';
import type { ParallelRunPlan } from '@/stores/ui/types';

export type PlanSendAction = 'improve' | 'implement';

type PlanToSend = { title: string; path: string | null; content: string };

type PlanSendPrompt = { visiblePrompt: string; planSubstance: string };

const PLAN_WITHOUT_FILE_NOTE = 'The plan is not stored as a file in the repository and has no file path. Its full current contents follow below this note and are the source of truth for the plan. Where the instructions above refer to the plan file, treat the plan as stored in OpenChamber project knowledge (it is edited through the OpenChamber UI): propose plan revisions as plan text in the chat rather than editing a file.';

export const renderPlanSendPrompt = (prompts: MagicPromptSnapshot, action: PlanSendAction, plan: PlanToSend): PlanSendPrompt => {
  const visiblePrompt = prompts.render(
    action === 'improve' ? 'plan.improve.visible' : 'plan.implement.visible',
    { plan_title: plan.title },
  );
  const instructionsText = prompts.render(
    action === 'improve' ? 'plan.improve.instructions' : 'plan.implement.instructions',
    { plan_title: plan.title, plan_path: plan.path ?? '' },
  );
  const planSubstance = plan.path
    ? instructionsText
    : [instructionsText, '', PLAN_WITHOUT_FILE_NOTE, '', plan.content].join('\n');
  return { visiblePrompt, planSubstance };
};

export const openPlanInParallelComposer = (prompts: MagicPromptSnapshot, plan: PlanToSend, target: ParallelRunPlan): void => {
  const { visiblePrompt, planSubstance } = renderPlanSendPrompt(prompts, 'implement', plan);
  openParallelComposer(`${visiblePrompt}\n\n${planSubstance}`, { project: target.projectRef, isolate: true, plan: target });
};
