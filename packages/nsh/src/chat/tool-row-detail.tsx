import { effect, Image, signal, Text, untracked, View } from "nsh";
import { z } from "zod";
import type { JsonValue } from "@/lib/opencode/model";
import { tokenizeShellCommand } from "@/components/chat/message/parts/toolRow/shellCommandPreview";
import { chatExternalLinkHref } from "@/components/chat/message/parts/chatExternalLinkHref";
import { getExternalFaviconUrl } from "@/lib/url";
import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { rowTooltip } from "../ui/row-tooltip";
import { renderAnimatedPathWithIcon } from "../ui/tool-path-rendering";
import { toolRowText } from "../ui/tool-row-text";

const openLink = (url: string) => {
  if (chatExternalLinkHref(url)) void openUrl(url);
};

export type ToolRowDetail = { kind: "reason" | "path" | "command" | "text" | "skill" | "link"; text: string; issue?: string; running?: number };

const FILLED_TEXT = z.string().refine((value) => value.trim() !== "");
export const inputText = (value: JsonValue | undefined): string | null => FILLED_TEXT.safeParse(value).data ?? null;

export const SEARCH_TOOLS = new Set(["grep", "search", "find", "ripgrep", "glob"]);
export const FETCH_TOOLS = new Set(["webfetch", "fetch", "curl", "wget"]);
const SHORT_DESCRIPTION_MAX = 50;
export const shortDescription = (value: string) => (value.length > SHORT_DESCRIPTION_MAX ? `${value.slice(0, SHORT_DESCRIPTION_MAX)}...` : value);

const TOKEN_CLASS = {
  plain: "",
  command: "text-tool-shell-command",
  keyword: "text-tool-shell-keyword",
  string: "text-tool-shell-string",
  variable: "text-tool-shell-variable",
  flag: "text-tool-shell-flag",
  operator: "text-tools-description",
  comment: "text-tools-description",
} satisfies Record<ReturnType<typeof tokenizeShellCommand>[number]["kind"], string>;

function FetchLink(props: { url: string }) {
  const failed = signal(false);
  effect(() => {
    void props.url;
    failed.set(false);
  });
  return (
    <View role="link" onPress={() => openLink(props.url)} tooltip={rowTooltip(<Text>{props.url}</Text>)}
      class="min-w-0 shrink flex-row items-center gap-1.5 hover:opacity-90">
      <If when={failed() ? null : getExternalFaviconUrl(props.url)}>{(src) => (
        <View class="size-[18px] shrink-0 items-center justify-center rounded bg-tile-inset">
          <Image src={src()} accessibilityElementsHidden class="size-3.5 rounded-sm" onError={() => failed.set(true)} />
        </View>
      )}</If>
      <Text class={`${toolRowText()} min-w-0 shrink truncate whitespace-nowrap text-tools-title underline decoration-tools-description underline-offset-2`}>{props.url}</Text>
    </View>
  );
}

export function ToolDetail(props: { detail: ToolRowDetail; showFileIcons: boolean; quiet: boolean; compact?: boolean; testID?: string; onOpenSkill: (name: string) => void }) {
  return () => {
    const { kind, text, issue, running } = props.detail;
    if (kind === "path") return <View testID={props.testID} class={`min-w-0 ${props.compact ? "shrink" : "flex-1"} flex-row items-center ${props.quiet ? "hover:opacity-90" : ""}`}>{renderAnimatedPathWithIcon(text, false, false, props.showFileIcons, toolRowText())}</View>;
    const tooltip = rowTooltip(<Text>{text}</Text>);
    if (kind === "link") return <FetchLink url={text} />;
    if (kind === "skill") return (
      <Text role="button" onPress={() => props.onOpenSkill(text)}
        class={`${toolRowText()} min-w-0 flex-1 truncate whitespace-nowrap text-tools-title hover:opacity-90`}>{text}</Text>
    );
    const width = props.compact || issue || running ? "shrink" : "flex-1";
    const described = kind === "command" ? (
      <Text class={`${toolRowText()} min-w-0 ${width} truncate whitespace-nowrap text-tools-title`} style={{ writingDirection: "ltr" }} tooltip={tooltip}>
        {tokenizeShellCommand(text).map((token) => <Text class={TOKEN_CLASS[token.kind]}>{token.text}</Text>)}
      </Text>
    ) : text ? (
      <Text class={`${toolRowText()} min-w-0 ${width} truncate whitespace-nowrap ${kind === "reason" ? "text-tools-description" : "text-tools-title"}`} tooltip={tooltip}>{text}</Text>
    ) : null;
    if (!issue && !running) return described;
    return (
      <View class={`min-w-0 ${props.compact ? "shrink" : "flex-1"} flex-row items-center gap-1`}>
        {described}
        {running ? <Text class={`${toolRowText()} shrink-0 text-status-info`}>{`${t("gitView.operation.state.running")} ×${running}`}</Text> : null}
        {issue ? <>
          {text ? <Text accessibilityElementsHidden class={`${toolRowText()} shrink-0 text-muted-foreground/60`}>·</Text> : null}
          <Text class={`${toolRowText()} max-w-[50%] shrink-0 truncate whitespace-nowrap text-status-error`} tooltip={rowTooltip(<Text>{issue}</Text>)}>{issue}</Text>
        </> : null}
      </View>
    );
  };
}

const LONGEST_BUSY_MS = 5 * 60 * 1000;

export function useBusyTitle(key: () => string, active: () => boolean, minimum: () => number) {
  const busy = signal(false);
  let shown: string | null = null;
  let started: number | null = null;
  effect(() => {
    const same = key() === shown;
    const running = active();
    shown = key();
    if (!same) started = null;
    if (running) {
      started ??= Date.now();
      busy.set(true);
      return;
    }
    const elapsed = started === null ? Infinity : Date.now() - started;
    const left = elapsed >= LONGEST_BUSY_MS ? 0 : untracked(minimum) - elapsed;
    started = null;
    if (left <= 0) {
      busy.set(false);
      return;
    }
    const timer = setTimeout(() => busy.set(false), left);
    return () => clearTimeout(timer);
  });
  return busy;
}
