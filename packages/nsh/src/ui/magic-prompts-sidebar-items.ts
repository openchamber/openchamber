export const defaultMagicPromptId = "git.commit.generate";

export const magicPromptGroups = [
  {
    id: "git",
    label: "settings.magicPrompts.sidebar.group.git",
    items: [
      { id: defaultMagicPromptId, label: "settings.magicPrompts.sidebar.item.gitCommitGenerate" },
      { id: "git.pr.generate", label: "settings.magicPrompts.sidebar.item.gitPrGenerate" },
      { id: "walkthrough", label: "settings.magicPrompts.sidebar.item.walkthrough" },
      { id: "git.conflict.resolve", label: "settings.magicPrompts.sidebar.item.gitConflictResolve" },
      { id: "git.integrate.cherrypick.resolve", label: "settings.magicPrompts.sidebar.item.gitCherrypickConflictResolve" },
    ],
  },
  {
    id: "planning",
    label: "settings.magicPrompts.sidebar.group.planning",
    items: [
      { id: "plan.todo", label: "settings.magicPrompts.sidebar.item.planTodo" },
      { id: "plan.improve", label: "settings.magicPrompts.sidebar.item.planImprove" },
      { id: "plan.implement", label: "settings.magicPrompts.sidebar.item.planImplement" },
    ],
  },
  {
    id: "session",
    label: "settings.magicPrompts.sidebar.group.session",
    items: [
      { id: "session.explore", label: "settings.magicPrompts.sidebar.item.sessionExplore" },
      { id: "session.summary", label: "settings.magicPrompts.sidebar.item.sessionSummary" },
      { id: "session.review", label: "settings.magicPrompts.sidebar.item.sessionWorkspaceReview" },
      { id: "session.plan", label: "settings.magicPrompts.sidebar.item.sessionFeaturePlan" },
      { id: "session.craftGoal", label: "settings.magicPrompts.sidebar.item.sessionCraftGoal" },
      { id: "session.catchup", label: "settings.magicPrompts.sidebar.item.sessionCatchUp" },
      { id: "session.debug", label: "settings.magicPrompts.sidebar.item.sessionDebug" },
      { id: "session.weigh", label: "settings.magicPrompts.sidebar.item.sessionWeigh" },
      { id: "session.fusion", label: "settings.magicPrompts.sidebar.item.sessionFusion" },
    ],
  },
  {
    id: "memory",
    label: "settings.magicPrompts.sidebar.group.memory",
    items: [
      { id: "memory.tidy", label: "settings.magicPrompts.sidebar.item.memoryTidy" },
      { id: "memory.toDocs", label: "settings.magicPrompts.sidebar.item.memoryToDocs" },
    ],
  },
] as const;
