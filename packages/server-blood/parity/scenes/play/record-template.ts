import type { Step } from '../types.ts';
import { templateJson, templateText, type Vars } from './template.ts';

export const expandStep = (step: Step, vars: Vars): Step => {
  const out: Step = { ...step };
  if (step.path !== undefined) out.path = templateText(step.path, vars);
  if (step.query !== undefined) out.query = Object.fromEntries(Object.entries(step.query).map(([key, value]) => [templateText(key, vars), templateText(value, vars)]));
  if (step.body !== undefined) out.body = templateJson(step.body, vars);
  if (step.raw !== undefined) out.raw = templateText(step.raw, vars);
  if (step.type !== undefined) out.type = templateText(step.type, vars);
  if (step.headers !== undefined) out.headers = Object.fromEntries(Object.entries(step.headers).map(([key, value]) => [key, templateText(value, vars)]));
  if (step.sh !== undefined) out.sh = templateText(step.sh, vars);
  return out;
};

export const inOrder = (steps: Step[]): Step[] => steps.filter((step) => step.join === undefined).map(({ start, ...step }) => {
  const keep = { ...step.keep, ...steps.find((other) => start !== undefined && other.join === start)?.keep };
  return Object.keys(keep).length > 0 ? { ...step, keep } : step;
});
