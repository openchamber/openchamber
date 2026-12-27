import { context, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { GuestTone } from "@openchamber/sdk";
import type { GuestToolCardResult, GuestToolCardView } from "@/lib/guests/tool-presentation";
import { dominantTextDirection } from "@/lib/i18n/textDirection";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { ChatExternalLink } from "./chat-external-link";
import { cx } from "./class-names";
import { FOCUS_FILL } from "./focus";
import { GuestIconMask } from "./guest-rail-icon";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rowTooltip } from "./row-tooltip";

export type GuestCardOpener = {
  icon: { kind: "name"; name: IconName } | { kind: "mask"; mask: string | undefined };
  open: (value: string) => void;
};

export type GuestToolCardProps = {
  result: GuestToolCardResult;
  guestId: string;
  tool: string;
  opener?: GuestCardOpener | null;
  testID?: string;
};

const STATUS_TONE_CLASS = {
  neutral: "bg-tile-inset text-muted-foreground",
  info: "bg-status-info-background text-status-info-text",
  success: "bg-status-success-background text-status-success-text",
  warning: "bg-status-warning-background text-status-warning-text",
  error: "bg-status-error-background text-status-error-text",
} satisfies Record<GuestTone, string>;

const MICRO = "text-[12px] leading-[17px]";
const META = "text-[12.5px] leading-[18px]";
const CODE = "font-mono text-[12px]";

const FIELD_MIN_WIDTH = 140;
const FIELD_GAP_X = 16;
const WIDE_LIST = 420;

export const CardLabelLeading = context("leading-[18px]");

const touch = platform.idiom === "phone" || platform.idiom === "pad";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function OpenerIcon(props: { icon: GuestCardOpener["icon"]; class: string }) {
  return () => {
    const icon = props.icon;
    return icon.kind === "name" ? <Icon name={icon.name} class={props.class} /> : <GuestIconMask src={icon.mask} className={props.class} />;
  };
}

function StatusBadge(props: { status: NonNullable<GuestToolCardView["status"]>; testID?: string }) {
  return (
    <View
      testID={props.testID}
      tooltip={rowTooltip(props.status.text)}
      class={cx("max-w-[45%] shrink-0 rounded px-1.5 py-0.5", STATUS_TONE_CLASS[props.status.tone])}
    >
      <Text class={cx("truncate font-medium", MICRO)}>{props.status.text}</Text>
    </View>
  );
}

function Fields(props: { fields: GuestToolCardView["fields"]; testID?: string }) {
  const width = signal(0);
  const columns = () => Math.max(1, Math.floor((width() + FIELD_GAP_X) / (FIELD_MIN_WIDTH + FIELD_GAP_X)));
  const rows = () => {
    const count = columns();
    const grouped: GuestToolCardView["fields"][] = [];
    props.fields.forEach((field, index) => {
      if (index % count === 0) grouped.push([]);
      grouped[grouped.length - 1]?.push(field);
    });
    return grouped;
  };
  return (
    <View testID={props.testID} class="gap-y-2.5" onLayout={({ bounds }) => width.set(bounds.size.width)}>
      {() =>
        rows().map((row, rowIndex) => (
          <View class="flex-row gap-x-4">
            {row.map((field, index) => (
              <View testID={part(props.testID, String(rowIndex * columns() + index))} class="min-w-0 flex-1 basis-0">
                <Text class={cx("truncate uppercase tracking-[0.12em] text-muted-foreground", MICRO)}>{field.label}</Text>
                <Text class={cx("text-foreground", META)}>{field.value}</Text>
              </View>
            ))}
            {Array.from({ length: columns() - row.length }, () => <View class="min-w-0 flex-1 basis-0" />)}
          </View>
        ))
      }
    </View>
  );
}

function SingleCard(props: { card: GuestToolCardView; opener: GuestCardOpener | null; testID?: string }) {
  const labelLeading = CardLabelLeading();
  const card = () => props.card;
  const hasOpen = () => props.opener !== null && card().open !== null;
  const hasHeader = () => card().label !== null || card().status !== null;
  const hasBody = () => card().title !== null || card().fields.length > 0 || card().link !== null || hasOpen();

  return (
    <View testID={props.testID} class="w-full max-w-[560px] overflow-hidden rounded-lg bg-oc-tile">
      {hasHeader() ? (
        <View testID={part(props.testID, "header")} class={cx("flex-row items-center gap-2 px-3 py-2", hasBody() && "border-b border-edge")}>
          <View class="min-w-0 flex-1" tooltip={rowTooltip(card().label)}>
            <Text class={cx("truncate text-start text-muted-foreground", CODE, labelLeading)}>{card().label}</Text>
          </View>
          {() => {
            const status = card().status;
            return status ? <StatusBadge testID={part(props.testID, "status")} status={status} /> : null;
          }}
        </View>
      ) : null}
      {hasBody() ? (
        <View testID={part(props.testID, "body")} class="gap-3 p-3">
          {card().title !== null ? (
            <Text testID={part(props.testID, "title")} class="text-start text-[13.5px] leading-[20px] font-semibold text-foreground">
              {card().title}
            </Text>
          ) : null}
          {card().fields.length > 0 ? <Fields testID={part(props.testID, "field")} fields={card().fields} /> : null}
          {card().link || hasOpen() ? (
            <View class="flex-row flex-wrap items-center justify-end gap-x-3 gap-y-1">
              {props.opener && card().open ? (
                <View
                  testID={part(props.testID, "open")}
                  role="button"
                  accessibilityLabel={card().open?.label}
                  onPress={() => props.opener?.open(card().open?.value ?? "")}
                  class={cx("max-w-full flex-row items-center gap-1 text-primary hover:underline", FOCUS_FILL, touch && "min-h-9")}
                >
                  <OpenerIcon icon={props.opener.icon} class="size-3 shrink-0" />
                  <Text class={cx("min-w-0 shrink truncate", META)}>{card().open?.label}</Text>
                </View>
              ) : null}
              {card().link ? (
                <ChatExternalLink
                  testID={part(props.testID, "link")}
                  href={card().link?.url ?? ""}
                  title={card().link?.url}
                  class="max-w-full flex-row items-center gap-1 text-primary hover:underline"
                >
                  <Text class={cx("min-w-0 shrink truncate", META)}>{card().link?.label}</Text>
                  <Icon name="external-link" class="size-3 shrink-0" />
                </ChatExternalLink>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function ListRow(props: { row: GuestToolCardView; last: boolean; wide: boolean; opener: GuestCardOpener | null; testID?: string }) {
  const labelLeading = CardLabelLeading();
  const row = () => props.row;
  const field = () => row().fields[0];
  const fieldTitle = () => {
    const first = field();
    return first ? `${first.label}: ${first.value}` : undefined;
  };
  const fieldLeads = () => row().title === null && field() !== undefined;
  const title = () => fieldLeads() ? field()?.value : row().title;
  const openLabel = () => {
    const open = row().open;
    return open ? `${open.label}: ${row().label ?? row().title ?? field()?.value ?? open.value}` : undefined;
  };

  return (
    <View
      testID={props.testID}
      class={cx("flex-row items-center gap-3 px-3 py-2", touch && "flex-wrap", !props.last && "border-b border-edge")}
    >
      {row().label !== null ? (
        <View class="max-w-[35%] shrink-0" tooltip={rowTooltip(row().label)}>
          <Text class={cx("truncate text-muted-foreground", CODE, labelLeading)}>{row().label}</Text>
        </View>
      ) : null}
      <View class={cx("min-w-0 flex-1", touch && "min-w-32")} tooltip={rowTooltip(fieldLeads() ? fieldTitle() : row().title)}>
        <Text
          class={cx("truncate text-foreground", META)}
          style={{ direction: dominantTextDirection(title()?.match(/\p{L}/u)?.[0]), textAlign: getInlineStartSide(direction()) }}
        >
          {title()}
        </Text>
      </View>
      {field() && !fieldLeads() && props.wide ? (
        <View class="max-w-[30%] shrink-0" tooltip={rowTooltip(fieldTitle())}>
          <Text class={cx("truncate text-muted-foreground", META)}>{field()?.value}</Text>
        </View>
      ) : null}
      {() => {
        const status = row().status;
        return status ? <StatusBadge status={status} /> : null;
      }}
      {props.opener && row().open ? (
        <View class={cx("max-w-[40%] shrink-0", touch && "ms-auto")} tooltip={rowTooltip(row().open?.label)}>
          <View
            testID={part(props.testID, "open")}
            role="button"
            accessibilityLabel={openLabel()}
            onPress={() => props.opener?.open(row().open?.value ?? "")}
            class={cx(
              "min-w-6 flex-row items-center justify-center gap-1 rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground",
              FOCUS_FILL,
              touch ? "h-9 min-w-9 px-2" : "-my-1 h-6",
            )}
          >
            <OpenerIcon icon={props.opener.icon} class="size-3.5 shrink-0" />
            {touch ? <Text class={cx("min-w-0 shrink truncate", META)}>{row().open?.label}</Text> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function GuestToolCard(props: GuestToolCardProps) {
  const opener = () => props.opener ?? null;
  const width = signal(0);
  return (): JSX.Element => {
    const result = props.result;
    if (result.kind === "card") return <SingleCard testID={props.testID} card={result.card} opener={opener()} />;
    return (
      <View testID={props.testID} class="w-full gap-1" onLayout={({ bounds }) => width.set(bounds.size.width)}>
        <View testID={part(props.testID, "list")} role="list" class="overflow-hidden rounded-lg bg-oc-tile">
          {result.rows.map((row, index) => (
            <ListRow
              testID={part(props.testID, `row-${index}`)}
              row={row}
              last={index === result.rows.length - 1}
              wide={width() >= WIDE_LIST}
              opener={opener()}
            />
          ))}
        </View>
        {result.hidden > 0 ? (
          <Text testID={part(props.testID, "more")} class={cx("text-muted-foreground", MICRO)}>
            {t("chat.toolPart.moreRows", { count: result.hidden })}
          </Text>
        ) : null}
      </View>
    );
  };
}
