import { computed, context, effect, untracked } from "nsh";

export type ReportWorkStatusPresence = (id: string, present: boolean) => void;

export const WorkStatusPresence = context<ReportWorkStatusPresence | null>(null);

export function countPresentSections(onChange: (count: number) => void): ReportWorkStatusPresence {
  const shown = new Set<string>();
  return (id, present) => {
    if (shown.has(id) === present) return;
    if (present) shown.add(id);
    else shown.delete(id);
    onChange(shown.size);
  };
}

export function useReportWorkStatusPresence(id: () => string, present: () => boolean) {
  const report = WorkStatusPresence();
  if (!report) return;
  const section = computed(id);
  const shown = computed(present);
  effect(() => {
    const reported = section();
    const visible = shown();
    untracked(() => report(reported, visible));
    return () => untracked(() => report(reported, false));
  });
}
