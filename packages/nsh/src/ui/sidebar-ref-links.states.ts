import type { SidebarRefLink } from "@/components/session/sidebar/sessions/SidebarRefLinks";

export const completedStatusKey = "sessions.sidebar.group.issue.status.completed";

type LayoutItem = Omit<SidebarRefLink, "text"> & { completed?: boolean };
type SidebarRefLinksState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  directory: string | null;
  discovery?: "ready" | "pending" | "failed";
  remote?: string;
  outsideRepositories?: ReadonlyMap<string, string>;
  items: readonly LayoutItem[];
};

const issue: LayoutItem = {
  key: "outside",
  icon: "record-circle",
  label: "#118826",
  completed: true,
  title: "Measured allocations randomly zero",
  url: "https://github.com/dotnet/runtime/issues/118826",
};
const tracker: LayoutItem = {
  key: "tracker",
  icon: "linear",
  label: "ENG-1",
  status: null,
  title: null,
  url: "https://linear.app/acme/issue/ENG-1",
};
const disabled: LayoutItem = { ...tracker, key: "disabled", icon: "git-pull-request", label: "#42", url: null };
const longRepo = "dotnet/runtime-with-a-long-repository-name";
const outside = new Map([[issue.key, "dotnet/runtime"]]);
const remote = "https://github.com/openchamber/openchamber.git";

export const sidebarRefLinksStates: readonly SidebarRefLinksState[] = [
  { id: "sidebar-ref-links-base", width: 320, direction: "ltr", directory: "/refs/outside", discovery: "ready", remote,
    outsideRepositories: outside, items: [issue, disabled, tracker] },
  { id: "sidebar-ref-links-owned", width: 320, direction: "ltr", directory: "/refs/owned", discovery: "ready",
    remote: "https://github.com/dotnet/runtime.git", items: [issue] },
  { id: "sidebar-ref-links-pending", width: 320, direction: "ltr", directory: "/refs/pending", discovery: "pending", items: [issue] },
  { id: "sidebar-ref-links-failed", width: 320, direction: "ltr", directory: "/refs/failed", discovery: "failed", items: [issue] },
  { id: "sidebar-ref-links-no-directory", width: 320, direction: "ltr", directory: null, items: [issue] },
  { id: "sidebar-ref-links-empty", width: 320, direction: "ltr", directory: null, items: [] },
  { id: "sidebar-ref-links-narrow", width: 162, direction: "ltr", directory: "/refs/outside", discovery: "ready", remote,
    outsideRepositories: new Map([[issue.key, longRepo]]), items: [{
      ...issue,
      url: `https://github.com/${longRepo}/issues/118826`,
      title: "Measured allocations randomly zero when the worker restarts with many active jobs",
    }] },
  { id: "sidebar-ref-links-rtl", width: 320, direction: "rtl", directory: "/refs/outside", discovery: "ready", remote,
    outsideRepositories: outside, items: [{
      ...issue,
      color: "var(--pr-merged)",
      title: "نتائج قياس الذاكرة تظهر صفراً عند إعادة تشغيل العامل",
    }] },
];

export function referenceItems(items: readonly LayoutItem[], completed: string): SidebarRefLink[] {
  return items.map(({ completed: useCompleted, ...item }) => {
    const status = useCompleted ? completed : item.status;
    return { ...item, status, text: status ? `${item.label} · ${status}` : item.label };
  });
}
