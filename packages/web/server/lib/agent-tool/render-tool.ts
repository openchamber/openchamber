import { SHARE_TOOL_PARAMETER } from '../share-pages/share-input.js';

export const RENDER_PAGE_UI_DESCRIPTION = [
  "Instead of html: one complete openui-lang program, the language of UI blocks, without the fence. Prefer it to html for a question: Choice and Input fields, drawn with the chat's own controls.",
  "Syntax: one statement per line, name = Component(args); first line root = Stack([...]). Args are positional only in signature order; name: value is not supported, so write Choice(\"id\", [\"A\", \"B\"], \"Pick one\"), never Choice(..., label=\"...\"). Strings \"...\" with \\\" for a \" inside, arrays [...], objects {key: value}. Every name must be reachable from root.",
  "With awaitAnswer the call returns summary (the button and the values in words) and data: { button, value, values, notes, note }: the pressed button's label and value, each field's value under its name, the notes the user wrote on single Choices under their names, and the note on the whole form. Every one is optional: the user can answer with a note and no button or option.",
].join(' ');

export const RENDER_PAGE_LATER_DESCRIPTION = [
  "Instead of awaitAnswer, for a decision the rest of your task does not wait on. The call returns pageId right away. The page stays open across restarts until the user answers or declines, or you withdraw it. Use render.withdraw as soon as the question settles.",
  "The VS Code extension shows such a page without answer controls, and inside an isolated space or a session another agent started with ownWork the call is refused; there, ask in text.",
  "Their answer reaches you later as a message in this session, with the page's title and what it asked, their summary and data: during your turn or as a new turn. Build the page as awaitAnswer's description says; a message the user writes meanwhile does not close it.",
  "What it asked is the page's static text, at most 2,000 characters, so write the question itself in the HTML, near the top, not with a script; the message says when it holds only part of the page.",
].join(' ');

export const RENDER_TOOL_DESCRIPTION = "Draw a finished HTML page inline in the chat, above your reply, or ask the user to choose on one (awaitAnswer). "
  + "Never for data: tables, charts, comparisons, steps and flows are openui-lang UI blocks in your reply, even when the user asks to see them. "
  + "A choice that sets the direction of the work: send ui with awaitAnswer; the form adds a note field for the user's conditions. A decision the rest of the task does not wait on: answerLater instead, and keep working. html is for mockups and custom drawings. "
  + "The page is part of your reply and sits on the chat's background: leave html, body and the outermost element without a background, add no outer card, border or banner title, and set boxes apart by tone. Style with the theme variables listed under html. "
  + "Use render.list to find open later pages in this session. Use render.withdraw as soon as a later question settles.";

export const SHARE_FIELDS = Object.freeze(Object.keys(SHARE_TOOL_PARAMETER.properties));

export const shareFoldBlock = (fields: readonly string[] | null) => (fields ? String.raw`        if ((args.share === undefined || args.share === null) && args.recipients !== undefined) {
          const share = {}
          for (const field of ${JSON.stringify(fields)}) {
            if (Object.hasOwn(args, field)) {
              share[field] = args[field]
              delete args[field]
            }
          }
          args.share = share
        }
` : '');

export const RENDER_ACCEPTED_HEADER = 'x-openchamber-render-accepted';

export const REPORT_RENDER_ACCEPTED = `
          const accepted = response.headers.get(${JSON.stringify(RENDER_ACCEPTED_HEADER)}) === "1" ? { accepted: true } : {}
          if (accepted.accepted) await progress(accepted)`;
