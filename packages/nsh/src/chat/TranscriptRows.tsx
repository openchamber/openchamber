import { Text, View } from "nsh";
import { PartImage, PartText, ToolDiff, ToolOutput } from "openchamber-native";

import { formatFileSize } from "../lib/file-size";
import type { PartShell } from "openchamber-native";
import type { Row } from "./rows";
import { summaryText } from "./rows";

type Of<K extends Row["kind"]> = Extract<Row, { kind: K }>;

const LINE = "flex-row items-center gap-1.5 rounded-xl py-1.5 pe-2 ps-px";
const META = "text-[12.5px] leading-[18px]";

const indent = (depth: number) => ({ paddingLeft: depth * 20 });

function Guides(props: { depth: () => number }) {
  return (
    <View class="absolute top-0 bottom-0 left-0 flex-row" style={{ width: props.depth() * 20 }}>
      <View class="ml-2 w-px bg-tools-border" />
    </View>
  );
}

function Counts(props: { additions: () => number; deletions: () => number }) {
  return (
    <If when={props.additions() + props.deletions() > 0}>
      <Text class={`${META} text-status-success`}>{`+${props.additions()}`}</Text>
      <Text class={`${META} text-status-error`}>{`−${props.deletions()}`}</Text>
    </If>
  );
}

function UserFile(props: { file: () => PartShell }) {
  const name = () => props.file().target ?? "File";
  const image = () => (props.file().mime ?? "").startsWith("image/");
  const detail = () => {
    const extension = name().includes(".") ? name().split(".").pop()?.toUpperCase() ?? "" : "";
    return [extension, formatFileSize(props.file().size)].filter(Boolean).join(" · ");
  };
  return (
    <View testID={`message-file-${name()}`} class={image() ? "items-start gap-1" : "h-16 w-36 justify-between rounded-lg bg-muted px-2 py-1"}>
      <If when={image()} else={<View class="flex-1 justify-between"><Text class="text-[12.5px] leading-[17px] text-surface-foreground">{name()}</Text><Text class={`${META} text-muted-foreground`}>{detail()}</Text></View>}>
        <PartImage partId={props.file().id} />
        <Text class="max-w-[128px] text-[12.5px] leading-[17px] text-surface-foreground">{name()}</Text>
      </If>
    </View>
  );
}

export function UserRow(props: { row: () => Of<"user"> }) {
  return (
    <View class="items-end pt-4">
      <If when={props.row().files.length > 0}>
        <View class="mb-2 flex-row flex-wrap justify-end gap-1.5">
          <Each of={props.row().files} key={(file) => file.id}>
            {(file) => <UserFile file={file} />}
          </Each>
        </View>
      </If>
      <View class="max-w-[85%] rounded-xl rounded-br-sm border border-primary/5 bg-chat-user-message-bg px-5 py-3">
        <If when={props.row().partId}>{(partId) => <PartText partId={partId()} variant="user" />}</If>
      </View>
      <View class="h-8 flex-row items-center justify-end pt-2 opacity-0 hover:opacity-100">
        <Text class={`${META} text-muted-foreground`}>{new Date(props.row().created).toLocaleTimeString()}</Text>
      </View>
    </View>
  );
}

export function FoldRow(props: { row: () => Of<"fold">; onToggle: () => void }) {
  return (
    <View role="button" onPress={props.onToggle} class={`${LINE} hover:bg-interactive-hover`}>
      <Text class={`${META} w-5 text-center text-tools-icon`}>{props.row().open ? "⌄" : "›"}</Text>
      <Text class={`${META} text-tools-description`}>{summaryText(props.row().summary, props.row().live)}</Text>
      <Counts additions={() => props.row().summary.additions} deletions={() => props.row().summary.deletions} />
      <If when={props.row().hidden > 0 && props.row().live}>
        <Text class={`${META} text-tools-description`}>{`· ${props.row().hidden} earlier steps`}</Text>
      </If>
    </View>
  );
}

export function GroupRow(props: { row: () => Of<"group">; onToggle: () => void }) {
  return (
    <View style={indent(props.row().depth)}>
      <Guides depth={() => props.row().depth} />
      <View role="button" onPress={props.onToggle} class={`${LINE} hover:bg-interactive-hover`}>
        <Text class={`${META} w-5 text-center text-tools-icon`}>{props.row().open ? "⌄" : "›"}</Text>
        <Text class={`${META} text-tools-description`}>{summaryText(props.row().summary, props.row().live)}</Text>
        <Counts additions={() => props.row().summary.additions} deletions={() => props.row().summary.deletions} />
      </View>
    </View>
  );
}

const TOOL_ICON = new Map([["read", "▤"], ["glob", "⌕"], ["grep", "⌕"], ["edit", "✎"], ["write", "✎"], ["shell", "›_"], ["bash", "›_"]]);
const TOOL_TITLE = new Map([["read", "Read"], ["glob", "Glob"], ["grep", "Search"], ["edit", "Edit"], ["write", "Write"], ["shell", "Shell"], ["bash", "Shell"]]);

export function ToolRow(props: { row: () => Of<"tool">; onToggle: () => void }) {
  const row = props.row;
  return (
    <View style={indent(row().depth)}>
      <Guides depth={() => row().depth} />
      <View
        role={row().expandable ? "button" : undefined}
        onPress={row().expandable ? props.onToggle : undefined}
        class={`${LINE} ${row().expandable ? "hover:bg-interactive-hover" : ""}`}
      >
        <Text class={`${META} w-5 text-center text-tools-icon`}>{row().open ? "⌄" : (TOOL_ICON.get(row().tool) ?? "•")}</Text>
        <Text class={`${META} text-tools-title ${row().status === "running" ? "opacity-70" : ""}`}>{TOOL_TITLE.get(row().tool) ?? row().tool}</Text>
        <If when={row().target}>
          {(target) => <Text class={`${META} flex-1 text-tools-description whitespace-nowrap`}>{target()}</Text>}
        </If>
        <Counts additions={() => row().additions} deletions={() => row().deletions} />
        <If when={row().status === "error"}>
          <Text class={`${META} text-destructive`}>failed</Text>
        </If>
      </View>
      <If when={row().open}>
        <View class="pb-2 pl-6">
          <If when={row().hasDiff} else={<ToolOutput partId={row().partId} />}>
            <ToolDiff partId={row().partId} />
          </If>
        </View>
      </If>
    </View>
  );
}

export function ReasoningRow(props: { row: () => Of<"reasoning">; onToggle: () => void }) {
  const row = props.row;
  return (
    <View style={indent(row().depth)}>
      <Guides depth={() => row().depth} />
      <View role="button" onPress={props.onToggle} class={`${LINE} hover:bg-interactive-hover`}>
        <Text class={`${META} w-5 text-center text-tools-icon`}>{row().open ? "⌄" : "✦"}</Text>
        <Text class={`${META} text-tools-description`}>{row().live ? "Thinking…" : "Thinking"}</Text>
        <If when={!row().open && !row().live}>
          <Text class={`${META} flex-1 text-tools-description whitespace-nowrap opacity-80`}>{row().preview}</Text>
        </If>
      </View>
      <If when={row().open}>
        <View class="mb-2 ml-2 max-h-80 border-l border-tools-border pl-4">
          <PartText partId={row().partId} variant="reasoning" />
        </View>
      </If>
    </View>
  );
}

export function TextRow(props: { row: () => Of<"text">; onSelect: (text: string) => void }) {
  return (
    <View class="my-1" style={indent(props.row().depth)}>
      <PartText partId={props.row().partId} variant="assistant" onSelectionChange={({ text }) => props.onSelect(text)} />
    </View>
  );
}

export function FooterRow(props: { row: () => Of<"footer"> }) {
  const facts = () => {
    const row = props.row();
    const bits = [row.model, row.agent].filter(Boolean);
    if (row.seconds != null) bits.push(`${row.seconds.toFixed(1)}s`);
    return bits.join(" · ");
  };
  return (
    <View class="mt-2 mb-1 pb-2">
      <Text class={`${META} text-muted-foreground`}>{facts()}</Text>
    </View>
  );
}
