export const REPLAY_TOUR = 'openchamber:replay-tour';
export const TOUR_SEEN = 'openchamber.tour.seen';

export function canReplayTour(context: {
  known: boolean;
  native: boolean;
  hostedMobile: boolean;
  vscode: boolean;
  detached: boolean;
}) {
  return context.known && !context.native && !context.hostedMobile && !context.vscode && !context.detached;
}

export type TourStep = 'welcome' | 'models' | 'leads' | 'pages' | 'devices' | 'project';

export function visibleTourStep(selection: { from: TourStep; target: TourStep }, catalogPending: boolean) {
  return catalogPending && selection.target === 'models' ? selection.from : selection.target;
}

export function tourSteps(enterprise: boolean, phone: boolean, machines: boolean): TourStep[] {
  const steps: TourStep[] = ['welcome'];
  if (!enterprise) steps.push('models');
  steps.push('leads');
  if (!enterprise) steps.push('pages');
  if (phone || machines) steps.push('devices');
  steps.push('project');
  return steps;
}
