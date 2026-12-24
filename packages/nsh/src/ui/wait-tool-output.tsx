import { Text, View } from "nsh";

import { prWatchedSchema, waitListedSchema, waitStartedSchema, type WaitEntry } from "@/components/chat/message/parts/openChamberToolEnvelope";
import { waitOrigin, waitSubject } from "@/components/chat/waitPresentation";

import { t, translate } from "../lib/i18n";
import { Icon } from "./icon";
import { Actions, List, ListRow, Section, WebLinkRow } from "./tool-result-parts";

const PR_STATUS_KEYS = {
  waking: "chat.toolPart.openchamber.pr.status.waking",
  unknown: "chat.toolPart.openchamber.pr.status.unknown",
  pending: "chat.toolPart.openchamber.pr.status.pending",
  passed: "chat.toolPart.openchamber.pr.status.passed",
  failed: "chat.toolPart.openchamber.pr.status.failed",
  open: "chat.toolPart.openchamber.pr.status.open",
} as const;

const PR_SOURCE = "pr";

const isPrStatus = (value: string | null | undefined): value is keyof typeof PR_STATUS_KEYS =>
  Boolean(value && Object.hasOwn(PR_STATUS_KEYS, value));

export type WaitToolBodyProps = { data: unknown; testID?: string };

export function PrWatchedBody(props: WaitToolBodyProps) {
  return () => {
    const parsed = prWatchedSchema.safeParse(props.data);
    if (!parsed.success) return null;
    const { url, number, title, status } = parsed.data.watching;
    const label = [number ? `#${number}` : undefined, title || undefined].filter(Boolean).join(" ");
    return (
      <>
        <WebLinkRow url={url} icon="git-pull-request" primary={label || url} secondary={status ? t(PR_STATUS_KEYS[status]) : undefined} />
        <Actions />
      </>
    );
  };
}

function WaitRow(props: { wait: WaitEntry; testID?: string }) {
  return () => {
    const wait = props.wait;
    const url = wait.args?.url;
    if (wait.source === PR_SOURCE && url !== undefined) {
      return (
        <View testID={props.testID} class="min-w-0">
          <WebLinkRow url={url} icon="git-pull-request" primary={wait.title} secondary={isPrStatus(wait.label) ? t(PR_STATUS_KEYS[wait.label]) : undefined} />
        </View>
      );
    }
    return (
      <ListRow
        testID={props.testID}
        icon={<Icon name="timer" class="size-3.5 shrink-0 text-muted-foreground" />}
        primary={waitSubject(wait, translate)}
        secondary={waitOrigin(wait)}
      />
    );
  };
}

export function WaitStartedBody(props: WaitToolBodyProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  return () => {
    const parsed = waitStartedSchema.safeParse(props.data);
    if (!parsed.success) return null;
    if ("watching" in parsed.data) return <PrWatchedBody data={props.data} />;
    const { waiting } = parsed.data;
    const code = waiting.source === "script" ? waiting.args?.code : undefined;
    return (
      <>
        <View testID={part("waiting")} class="min-w-0">
          <WaitRow wait={waiting} />
        </View>
        {code ? (
          <Section label={t("chat.waits.source.script")}>
            <Text testID={part("code")} class="font-mono text-[12px] leading-[18px] text-foreground">{code}</Text>
          </Section>
        ) : null}
        <Actions />
      </>
    );
  };
}

export function WaitListedBody(props: WaitToolBodyProps) {
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  return () => {
    const parsed = waitListedSchema.safeParse(props.data);
    if (!parsed.success) return null;
    const { waiting, sources } = parsed.data;
    const sourceTitle = (source: (typeof sources)[number]) => {
      if (source.source === "timer") return t("chat.waits.source.timer");
      if (source.source === "script") return t("chat.waits.source.script");
      if (source.source === PR_SOURCE) return t("chat.waits.source.pr");
      return source.title;
    };
    return (
      <>
        {waiting.length > 0 ? (
          <Section label={t("chat.toolPart.openchamber.wait.waiting")}>
            <View testID={part("waiting")} class="min-w-0 flex-col gap-0.5">
              {waiting.map((wait) => <WaitRow testID={part(`wait-${wait.waitId}`)} wait={wait} />)}
            </View>
          </Section>
        ) : null}
        <Section label={t("chat.toolPart.openchamber.wait.sources")}>
          <List count={sources.length}>
            {sources.map((source) => <ListRow primary={sourceTitle(source)} secondary={waitOrigin(source)} />)}
          </List>
        </Section>
        <Actions />
      </>
    );
  };
}
