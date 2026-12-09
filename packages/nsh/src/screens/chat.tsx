import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";

import { Edge, TopLight } from "../ui/edge";
import { Icon } from "../ui/icon";
import { IconButton } from "../ui/icon-button";
import { answer, composer, session } from "./fixture";
import type { Block, Inline } from "./fixture";

export function Header(props: { title?: string }) {
  return (
    <View role="tablist" accessibilityLabel="Main navigation" class="h-12 flex-row items-center pl-4 pr-2.5">
      {props.title ? (
        <>
          <Text class="py-[3.5px] text-[14px] leading-[17.5px] text-foreground">{props.title}</Text>
          <View
            role="button"
            accessibilityLabel="Open session actions"
            class="ml-1.5 h-[18px] w-6 items-center justify-center rounded-[5px] px-1.5 text-muted-foreground hover:bg-interactive-hover"
          >
            <Icon name="more" />
          </View>
          <View class="flex-1" />
          <IconButton icon="scan-2" label="Auto-discover dev server" class="text-oc-quiet-icon" />
        </>
      ) : (
        <View class="flex-1" />
      )}
      <IconButton icon="panel-card" label="Toggle work-status panel" pressed class="ml-2" />
    </View>
  );
}

const INLINE = {
  text: "",
  code: "rounded-[6px] bg-markdown-inline-code-chip px-[5.6px] py-[1.6px] font-mono text-[12px] leading-[15px] text-markdown-inline-code",
  file: "font-mono text-[12px] leading-[15px] text-markdown-inline-code underline",
} satisfies Record<Inline["kind"], string>;

function inline(part: Inline): JSX.Element {
  return part.kind === "text" ? part.text : <Text class={INLINE[part.kind]}>{part.text}</Text>;
}

function Prose(props: { content: Inline[] }) {
  return <Text class="text-[14px] leading-[23px] text-markdown-prose">{props.content.map(inline)}</Text>;
}

function MarkdownBlock(props: { block: Block }) {
  const block = props.block;
  if (block.kind === "heading") {
    return <Text class="text-[14px] font-bold leading-[23px] text-foreground">{block.text}</Text>;
  }
  if (block.kind === "paragraph") return <Prose content={block.content} />;
  return (
    <View role="list" class="gap-1">
      {block.items.map((item) => (
        <View class="ml-5">
          <View class="absolute -left-4 top-2.5 size-[5px] rounded-full bg-markdown-prose" />
          <Prose content={item} />
        </View>
      ))}
    </View>
  );
}

function UserMessage(props: { text: string }) {
  return (
    <View class="items-end">
      <View class="rounded-[12px] rounded-br-[4px] border border-chat-user-message-border bg-chat-user-message-bg px-5 py-3">
        <Text class="text-[14px] leading-[23px] text-markdown-prose">{props.text}</Text>
      </View>
    </View>
  );
}

function TurnSummary() {
  const turn = session.turn;
  return (
    <View
      role="button"
      accessibilityLabel={`${turn.worked} ${turn.changed} ${turn.added} ${turn.removed} ${turn.rest}`}
      class="h-8 flex-row items-center rounded-[12px] py-1 pl-px pr-2 text-[12.5px] leading-[24px]"
    >
      <Icon name="stack" class="size-3.5 text-muted-foreground" />
      <Text class="ml-1.5 text-foreground">{turn.worked}</Text>
      <Text class="ml-1.5 text-foreground">{turn.changed}</Text>
      <Text class="ml-1 text-status-success tabular-nums">{turn.added}</Text>
      <Text class="ml-1 text-destructive tabular-nums">{turn.removed}</Text>
      <Text class="ml-1.5 text-tools-description">{turn.rest}</Text>
    </View>
  );
}

function TurnFooter() {
  return (
    <View class="h-[18px] flex-row items-center text-[12.5px] leading-[18px] text-muted-foreground">
      <Icon name="brain-ai-3" class="size-[13px] text-status-success" />
      <Text class="ml-1.5">{session.model}</Text>
      <Text class="ml-1 opacity-60">{`/ ${session.variant}`}</Text>
      <Text class="ml-1.5 opacity-60">·</Text>
      <Text class="ml-1.5">{session.agent}</Text>
      <Text class="ml-1.5 opacity-60 tabular-nums">·</Text>
      <Text class="ml-1.5 tabular-nums">{session.duration}</Text>
    </View>
  );
}

export function Transcript() {
  return (
    <View class="w-[720px] self-center pt-16">
      <UserMessage text={session.prompt} />
      <View class="mt-8">
        <TurnSummary />
      </View>
      <View class="mt-1 gap-[10.4px]">
        {answer.map((block) => (
          <MarkdownBlock block={block} />
        ))}
      </View>
      <View class="mt-4">
        <TurnFooter />
      </View>
    </View>
  );
}

function ComposerIcon(props: { icon: Parameters<typeof Icon>[0]["name"]; label: string; class?: string }) {
  return (
    <View role="button" accessibilityLabel={props.label} class={`size-6 items-center justify-center text-foreground ${props.class ?? ""}`}>
      <Icon name={props.icon} />
    </View>
  );
}

export function Composer() {
  return (
    <View class="relative w-[720px] self-center rounded-[12px] bg-oc-composer-background shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:shadow-[0_2px_4px_0_rgba(0,0,0,0.25),0_1px_2px_0_rgba(0,0,0,0.25)]">
      <TopLight radius={12} class="bg-white/70 dark:bg-white/4" />
      <Edge radius={12} outside class="border-black/14 dark:border-black/55" />
      <Edge radius={12} class="border-transparent dark:border-white/8" />
      <View testID="chat-input" class="h-[52px] pb-2 pl-3 pt-4">
        <Input
          multiline
          placeholder={composer.placeholder}
          accessibilityLabel={composer.placeholder}
          class="h-[21px] pl-px pr-3 text-[14px] leading-[21px] text-foreground placeholder:text-composer-placeholder"
        />
      </View>
      <View class="h-11 flex-row items-center pl-2.5 pr-2">
        <ComposerIcon icon="add-circle" label="Add attachment" />
        <ComposerIcon icon="shield-user" label="Permissions: ask every time" class="ml-1.5 rounded-[7px]" />
        <ComposerIcon icon="target" label="Start a goal with the next message" class="ml-1.5" />
        <View class="flex-1" />
        <View role="button" accessibilityLabel={composer.model} class="h-8 justify-center">
          <Text class="text-[12.5px] font-medium leading-[18px] text-foreground">{composer.model}</Text>
        </View>
        <View role="button" accessibilityLabel={`Thinking: ${composer.thinking}`} class="ml-1.5 h-8 flex-row items-center">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground-60">/</Text>
          <Text class="ml-1 text-[12.5px] font-medium leading-[18px] text-muted-foreground">{composer.thinking}</Text>
        </View>
        <View role="button" accessibilityLabel={composer.agent} class="ml-4 h-8 flex-row items-center gap-1.5">
          <Icon name="ai-agent" class="text-agent-build" />
          <Text class="text-[12.5px] font-medium leading-[18px] text-foreground">{composer.agent}</Text>
        </View>
        <ComposerIcon icon="mic" label="Start dictation" class="ml-5" />
        <View role="button" accessibilityLabel="Send message" class="ml-2 size-7">
          <View class="size-7 items-center justify-center rounded-full bg-oc-action-disc-idle text-muted-foreground">
            <Icon name="arrow-up" />
          </View>
        </View>
      </View>
    </View>
  );
}
