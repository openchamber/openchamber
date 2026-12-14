export const sidebarFixtureProject = { id: "fixture", path: "/fixture/sidebar", label: "Example project", normalizedPath: "/fixture/sidebar" };

export type SessionSidebarBranch = "desktop" | "no-sessions" | "hidden" | "mobile" | "phone" | "phone-search" | "update" | "worktree" | "narrow";

function state(branch: SessionSidebarBranch, direction: "ltr" | "rtl" = "ltr") {
  return {
    branch, direction, id: `session-sidebar-${branch}${direction === "rtl" ? "-rtl" : ""}`,
    width: branch === "narrow" ? 235 : 320,
    height: 440,
    isVisible: branch !== "hidden",
    mobileVariant: branch === "mobile" || branch === "phone" || branch === "phone-search",
    hasProject: branch === "no-sessions" || branch === "worktree",
    phone: branch === "phone" || branch === "phone-search",
  };
}

export const sessionSidebarStates = [
  state("desktop"), state("no-sessions"), state("hidden"), state("mobile"), state("phone"), state("phone-search"), state("update"), state("worktree"), state("narrow", "rtl"),
];
export const sessionSidebarStateOf = (id: string) => sessionSidebarStates.find((state) => state.id === id) ?? sessionSidebarStates[0]!;
