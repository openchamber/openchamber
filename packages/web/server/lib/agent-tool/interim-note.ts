import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';

export const INTERIM_NOTE_TOOL = 'openchamber_interim';

const notes = 'globalThis[Symbol.for("openchamber.subagent.interim")]';

const INTERIM_NOTE_DESCRIPTION = 'Call this last in a turn you end only to wait for a background command or subagent you started, with nothing yet for your parent agent to act on. '
  + 'It then reads your note together with your next answer instead of being woken for it now. '
  + 'A turn that ends with a question or with your result goes without this call and reaches your parent at once, also while a server or command you leave running goes on.';

const BACKGROUND_REMINDER = `If you now end your turn only to wait for this command, call ${INTERIM_NOTE_TOOL} first. A question or your result needs no such call.`;

export const INTERIM_NOTE_ENTRY = `    if (${notes}) tools.add({
      name: ${JSON.stringify(INTERIM_NOTE_TOOL)},
      description: ${JSON.stringify(INTERIM_NOTE_DESCRIPTION)},
      options: { codemode: false },
      input: { type: "object", properties: {}, additionalProperties: true },
      async execute(_input, context) {
        ${notes}.add(context.sessionID)
        return { content: "Marked as an interim note. End your turn now; what you wait for wakes you." }
      },
    })
`;

export const INTERIM_NOTE_HOOK = `
    const interimNotes = ${notes}
    if (interimNotes) {
      const readSession = async (sessionID) => {
        const session = await ctx.session.get({ sessionID }).catch(() => null)
        return session?.data ?? session
      }
      const reportsToAgentWorker = async (sessionID) => {
        const parentID = (await readSession(sessionID))?.parentID
        const parent = parentID ? await readSession(parentID) : null
        return Boolean(parent) && !parent.parentID && parent.metadata?.openchamber?.kind === ${JSON.stringify(OPERATOR_CHILD_KIND)}
      }
      const offerInterimNote = async (draft) => {
        if (!draft.tools || !Object.hasOwn(draft.tools, ${JSON.stringify(INTERIM_NOTE_TOOL)})) return
        if (!await reportsToAgentWorker(draft.sessionID)) delete draft.tools[${JSON.stringify(INTERIM_NOTE_TOOL)}]
      }
      for (const name of ${JSON.stringify(MODEL_REQUEST_HOOKS)}) await ctx.session.hook(name, offerInterimNote)
      await ctx.session.hook("prompt", (event) => { interimNotes.delete(event.sessionID) })
      if (ctx.tool.hook) {
        await ctx.tool.hook("execute.before", (event) => {
          if (event.tool !== ${JSON.stringify(INTERIM_NOTE_TOOL)}) interimNotes.delete(event.sessionID)
        })
        await ctx.tool.hook("execute.after", async (event) => {
          if (event.tool !== "shell" || event.codemode || event.result?.metadata?.status !== "running") return
          if (!await reportsToAgentWorker(event.sessionID)) return
          const content = event.result.content ?? []
          event.result = { ...event.result, content: [...(Array.isArray(content) ? content : [{ type: "text", text: content }]), { type: "text", text: ${JSON.stringify(BACKGROUND_REMINDER)} }] }
        })
      }
    }`;
