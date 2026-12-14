import { z } from "zod";

export const DIAGRAM_HOST = "embed.diagrams.net";
export const DIAGRAM_TITLE = "Diagrams.net";

const ORIGIN = `https://${DIAGRAM_HOST}`;
const BLANK_XML = '<mxfile><diagram id="new" name="Page-1"><mxGraphModel dx="0" dy="0" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';

type DiagramAction =
  | { action: "load"; xml: string; autosave: true }
  | { action: "template" }
  | { action: "focus" };

type DiagramSessionOptions = {
  token: string;
  dark: boolean;
  readOnly: boolean;
  xml: string;
  latestXml: () => string;
  takeTemplate: () => boolean;
  send: (data: string) => void;
  onChange: (xml: string) => void;
  schedule?: typeof scheduleTimer;
};

const envelopeSchema = z.tuple([z.string(), z.string()]);
const eventSchema = z.object({ event: z.string(), xml: z.string().optional(), error: z.unknown().optional() });

function scheduleTimer(run: () => void, delay: number) {
  const timer = setTimeout(run, delay);
  return () => clearTimeout(timer);
}

function bridgePage({ token, dark, readOnly }: DiagramSessionOptions): string {
  const ui = readOnly ? "simple" : dark ? "dark" : "kennedy";
  const chrome = readOnly ? "1" : "0";
  const src = `${ORIGIN}/?embed=1&proto=json&ui=${ui}&spin=1&libraries=${readOnly ? 0 : 1}&chrome=${chrome}&nav=${chrome}&layers=${chrome}&noSaveBtn=1&noExitBtn=1&saveAndExit=0`;
  return `<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src ${ORIGIN}; base-uri 'none'; form-action 'none'">
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style>
<script>
(() => {
  const origin = ${JSON.stringify(ORIGIN)};
  const token = ${JSON.stringify(token)};
  globalThis.addEventListener("message", ({source, origin: from, data}) => {
    const frame = globalThis.frames[0];
    if (!frame || typeof data !== "string") return;
    if (source === frame && from === origin) {
      globalThis.nsh.postMessage(JSON.stringify([token, data]));
    } else if (source === null || source === globalThis.parent) {
      const [key, action] = JSON.parse(data);
      if (key !== token) return;
      if (action.action === "focus") frame.focus();
      else frame.postMessage(JSON.stringify(action), origin);
    }
  });
})();
</script>
<iframe title="${DIAGRAM_TITLE}" src="${src.replaceAll("&", "&amp;")}" allow="clipboard-read; clipboard-write" sandbox="allow-scripts allow-same-origin allow-modals allow-downloads allow-popups" referrerpolicy="no-referrer"></iframe>`;
}

export function createDiagramSession(options: DiagramSessionOptions) {
  let phase: "waiting" | "loading" | "loaded" = "waiting";
  let cancelTemplate: (() => void) | undefined;
  let disposed = false;
  const send = (action: DiagramAction) => {
    if (!disposed) options.send(JSON.stringify([options.token, action]));
  };

  return {
    html: bridgePage(options),
    focusFrame: () => send({ action: "focus" }),
    receive(raw: string) {
      if (disposed) return;
      let message: z.infer<typeof eventSchema>;
      try {
        const envelope = envelopeSchema.safeParse(JSON.parse(raw));
        if (!envelope.success || envelope.data[0] !== options.token) return;
        const event = eventSchema.safeParse(JSON.parse(envelope.data[1]));
        if (!event.success) return;
        message = event.data;
      } catch {
        return;
      }
      if (message.event === "init" && phase === "waiting") {
        phase = "loading";
        send({ action: "load", xml: options.latestXml() || BLANK_XML, autosave: true });
      } else if (message.event === "load" && phase === "loading" && message.error === undefined) {
        phase = "loaded";
        if (!options.xml) {
          cancelTemplate = (options.schedule ?? scheduleTimer)(() => {
            if (!disposed && options.takeTemplate()) send({ action: "template" });
          }, 500);
        }
      } else if (message.event === "autosave" && phase === "loaded" && message.xml !== undefined) {
        options.onChange(message.xml);
      }
    },
    dispose() {
      disposed = true;
      cancelTemplate?.();
    },
  };
}
