import { SHARE_TOOL_PARAMETER } from '../share-pages/share-input.js';

export const RENDER_PAGE_UI_DESCRIPTION = [
  "Instead of html: one complete openui-lang program, the language of UI blocks, without the fence. Prefer it to html for a question: Choice and Input fields, drawn with the chat's own controls.",
  "Syntax: one statement per line, name = Component(args); first line root = Stack([...]). Args are positional only in signature order; name: value is not supported, so write Choice(\"id\", [\"A\", \"B\"], \"Pick one\"), never Choice(..., label=\"...\"). Strings \"...\" with \\\" for a \" inside, arrays [...], objects {key: value}. Every name must be reachable from root.",
  "With awaitAnswer the call returns summary (the button and the values in words) and data: { button, value, values, notes, note }: the pressed button's label and value, each field's value under its name, the notes the user wrote on single Choices under their names, and the note on the whole form. Every one is optional: the user can answer with a note and no button or option.",
].join(' ');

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
