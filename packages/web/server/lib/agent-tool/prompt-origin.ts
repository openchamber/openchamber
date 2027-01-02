import { MODEL_REQUEST_HOOKS } from '../opencode/model-request-hooks.js';

const quoteOnOneLine = (value: string) => JSON.stringify(
  Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, 120).join(''),
).replace(/</g, '\\u003c');

export const PROMPT_ORIGIN_HOOK = `
    const quoteOnOneLine = ${quoteOnOneLine.toString()}
    const namePromptSender = (draft) => {
      if (!resolveConnection() || !Array.isArray(draft.messages)) return
      draft.messages = draft.messages.map((message) => {
        const sender = message.role === "user" ? message.metadata?.openchamber?.promptedBy : undefined
        const [id, title] = [sender?.sessionID, sender?.title].map((value) => typeof value === "string" && value.trim() ? quoteOnOneLine(value) : "")
        if (!id) return message
        const text = "<system-update>\\nThis message came from session " + id + (title && ", titled " + title)
          + ", not from the user.\\n</system-update>\\n"
        return { ...message, content: [{ type: "text", text }, ...message.content] }
      })
    }
    for (const name of ${JSON.stringify(MODEL_REQUEST_HOOKS)}) await ctx.session.hook(name, namePromptSender)`;
