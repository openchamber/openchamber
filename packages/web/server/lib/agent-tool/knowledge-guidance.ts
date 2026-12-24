export const KNOWLEDGE_TOOL_DESCRIPTION = "The project's Notes, Todos and Plans, shown in OpenChamber's Project knowledge panel and shared by its sessions: a plan the user asks to save goes here through save with kind plan, and a revision through save with the plan's id and expected, in Plan mode too. One action per call; list returns everything unless kind, planId or ready narrows it; pass kind todo, note or plan when you need only those. "
  + "Notes: short facts the user wants at hand; your own learnings go to the project's agent docs or memory. Todos: the user's backlog; add one when asked or when you stop with work left, never for the steps of your current task. "
  + "A note or todo may belong to a plan (planId), and a todo may depend on other todos of that plan (dependsOn); list with ready for the todos that can start. "
  + "Plans: markdown files. list gives their paths; read them with your file tools and, outside Plan mode, edit them there; save creates one, or with its id replaces it whole. A new plan the user asks to save goes through save, in Plan mode too: the panel does not show a file written elsewhere, such as in ~/.opencode/plan. Write one there only when the user asks for a file. A plan starts with a # title, then a ## Steps heading with one - [ ] item per coarse step, then the detail. A plan written for the user: save, show, wait for their comments; they send it to a session. Implementing one: tick each step (- [x]) as you finish it and change nothing else unless asked; never drop a constraint. "
  + "Replacing a note or plan: pass expected. If the save fails on it, refresh and retry the save with the same id.";

const PLAN_SAVE_NOTE = "In Plan mode, a plan the user asks to save goes to Project knowledge: call knowledge.save with kind plan through the openchamber_knowledge tool, which Plan mode allows. To revise a saved plan, call knowledge.save with its id and expected: Plan mode blocks file edits there. Write a plan file in the Plan mode folder only when the user asks for a file; that request does not go to Project knowledge.";

export const PLAN_SAVE_NOTE_HELPER = `const notePlanSaves = (draft) => {
  const note = ${JSON.stringify(PLAN_SAVE_NOTE)}
  const plan = /(^|\\n)You are in Plan mode\\./
  const reminders = { system: plan, user: /^<system-(update|reminder)>\\nYou are in Plan mode\\./ }
  draft.messages = draft.messages.flatMap((message) => {
    const reminder = reminders[message.role]
    const part = reminder && message.content.length === 1 ? message.content[0] : undefined
    if (part?.type !== "text" || !reminder.test(part.text)) return [message]
    const text = message.role === "system" ? note : "<system-update>\\n" + note + "\\n</system-update>"
    return [message, { role: message.role, content: [{ type: "text", text }] }]
  })
  if (draft.system.some((part) => plan.test(part.text))) draft.system = [...draft.system, { type: "text", text: note }]
}
`;
