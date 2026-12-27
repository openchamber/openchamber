import { computed, View } from "nsh";
import { Transcript as NativeTranscript } from "openchamber-native";
import { resolveAttachMode } from "@openchamber/sdk";

import { guestPanelHiddenHere } from "@/components/chat/markdown/guestLinkClick";
import { openGuestFrameSurface, useFrameSurfaceInView } from "@/components/layout/openGuestFrameSurface";
import { openGuestWithItem } from "@/lib/guests/dialog-store";
import { useGuestScopeStore } from "@/lib/guests/folders";
import { guestPackageIconSrc, resolveGuestIconName } from "@/lib/guests/icon";
import { machineIconSrc, useGuestInWindow } from "@/lib/guests/machine-store";
import { guestPanelOpensHere } from "@/lib/guests/phone";
import { guestToolHeaderReadsOutput, matchGuestToolRule, renderGuestToolHeader, type GuestToolRule } from "@/lib/guests/tool-presentation";
import { useGuestIconSource } from "@/lib/guests/useGuestIconSource";
import type { ToolPart } from "@/lib/opencode/model";
import { executeScript, isExecuteTool, soleDirectCall } from "@/lib/opencode/tools";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";
import { pluginModeFromId } from "@/lib/surfaces/modes";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { CardLabelLeading, type GuestCardOpener } from "../ui/guest-tool-card";
import { toast } from "../ui/toast";
import { ToolExpandedContent } from "../ui/tool-expanded-content";
import { ReplyLinks } from "./reply-links";
import type { Row } from "./rows";
import { ScriptDetails } from "./ScriptBody";
import { scriptPart } from "./script-part";

type ToolRow = Extract<Row, { kind: "tool" }>;

export type GuestCall = { rule: GuestToolRule; part: ToolPart; script?: ToolPart };

export function createGuestCall(row: () => ToolRow, sessionId: () => string) {
  const links = ReplyLinks();
  const call = computed((): GuestCall | null => {
    const rules = links?.guestToolRules?.() ?? [];
    if (rules.length === 0) return null;
    const current = row();
    const read = (tool: string, withOutput: boolean): ToolPart => ({ ...scriptPart({ ...current, tool }, withOutput), sessionID: sessionId() });
    if (!isExecuteTool(current.tool)) {
      const rule = matchGuestToolRule(rules, current.tool);
      return rule && { rule, part: read(current.tool, guestToolHeaderReadsOutput(rule)) };
    }
    if (current.status !== "completed" || current.hasDiff) return null;
    const script = read(current.tool, false);
    const direct = soleDirectCall("metadata" in script.state ? script.state.metadata : undefined);
    const rule = direct && matchGuestToolRule(rules, direct.tool);
    if (!direct || !rule) return null;
    const { state } = read(current.tool, guestToolHeaderReadsOutput(rule));
    return { rule, script, part: { ...script, tool: direct.tool, state: { ...state, input: direct.input } } };
  });
  const header = computed(() => {
    const shown = call();
    if (!shown) return null;
    const { state } = shown.part;
    return renderGuestToolHeader(shown.rule, {
      input: state.input,
      output: state.status === "completed" ? state.output : undefined,
      metadata: "metadata" in state ? state.metadata : undefined,
    });
  });
  const drawsBody = () => {
    const shown = call();
    if (!shown) return false;
    const { output, inputCode, hideInputPreview } = shown.rule;
    return shown.script !== undefined || (!row().hasDiff && !row().shell && !row().subagent
      && Boolean((output && output !== "auto") || inputCode || hideInputPreview));
  };
  return { call, header, drawsBody };
}

const latestOpenByGuest = new Map<string, number>();

function useCardOpener(guestId: string, tool: string, directory: string): GuestCardOpener | null {
  const guest = useGuestInWindow(guestId);
  const scopePaths = useGuestScopeStore((state) => state.paths);
  const mode = pluginModeFromId(guestId);
  const inView = useFrameSurfaceInView(mode, directory || null);
  const dialog = guest !== undefined && resolveAttachMode(guest.attach) === "dialog";
  const reachable = guest !== undefined && guestPanelOpensHere(guest) && guestPanelHiddenHere(guest, scopePaths) === null
    && (dialog || (directory !== "" && inView));
  const iconSrc = reachable ? machineIconSrc(guest, guest.icon) ?? guestPackageIconSrc(guest.id, guest.icon, getRuntimeUrlResolver().authenticatedAsset) : undefined;
  const mask = useGuestIconSource(iconSrc ?? "");
  if (!reachable) return null;
  return {
    icon: iconSrc ? { kind: "mask", mask } : { kind: "name", name: resolveGuestIconName(guest.icon) },
    open: (value) => {
      const item = { kind: "tool", tool, value } as const;
      if (dialog) {
        openGuestWithItem(guest, item, directory);
        return;
      }
      const click = (latestOpenByGuest.get(guest.id) ?? 0) + 1;
      latestOpenByGuest.set(guest.id, click);
      void Promise.resolve(openGuestFrameSurface(mode, directory, guest, { item })).then((result) => {
        if (!result.ok && !result.superseded && latestOpenByGuest.get(guest.id) === click) toast.error(t("chat.toolPart.cardOpenFailed", { name: guest.name }));
      });
    },
  };
}

export function GuestCallBody(props: { call: GuestCall; partId: string; directory: string; onInspect: () => void }) {
  const links = ReplyLinks();
  const opener = useHook(() => useCardOpener(props.call.rule.guestId, props.call.part.tool, links?.directory() || props.directory));
  const part = computed((): ToolPart => {
    const { part: shown } = props.call;
    const text = () => NativeTranscript.copyableToolOutput(props.partId) ?? "";
    if (shown.state.status === "completed") return { ...shown, state: { ...shown.state, output: text() } };
    if (shown.state.status === "error") return { ...shown, state: { ...shown.state, error: text() } };
    return shown;
  });
  return (
    <View class="min-w-0">
      <CardLabelLeading.Provider value="leading-[26px]">
        <ToolExpandedContent testID={`tool-guest-${props.partId}`} part={part()} state={part().state} currentDirectory={props.directory} isExpanded
          presentation={props.call.rule} opener={opener()} headerActionsSlot={null} />
      </CardLabelLeading.Provider>
      <If when={props.call.script}>
        {(script) => <ScriptDetails id={props.partId} onInspect={props.onInspect} input={props.call.part.state.input} code={executeScript(script().state.input)} />}
      </If>
    </View>
  );
}
