import { Image, openUrl, signal, Text, View } from "nsh";
import type { PressEvent, TextStyle } from "nsh";

import type { TrackerItemEvent } from "@/components/sourceBoard/openTrackerItem";
import type { SidebarRefLink } from "@/components/session/sidebar/sessions/SidebarRefLinks";
import { useOutsideRepository } from "@/components/sourceBoard/useOutsideRepository";
import { hasRightToLeftText } from "@/lib/i18n/textDirection";

import { useHook } from "../state/hooks/use-hook";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { icons } from "./icons";

export type { SidebarRefLink };

export const SIDEBAR_REF_TOOLTIP_CLOSE_DELAY_MS = 750;

export type SidebarRefLinksProps = {
  items: readonly SidebarRefLink[];
  directory: string | null;
  openTrackerItem?: (url: string, directory: string | null, event: TrackerItemEvent) => void;
  testID?: string;
};

const COLOR_CLASSES = new Map([
  ["var(--pr-open)", "text-pr-open"],
  ["var(--pr-draft)", "text-pr-draft"],
  ["var(--pr-blocked)", "text-pr-blocked"],
  ["var(--pr-closed)", "text-pr-closed"],
  ["var(--pr-merged)", "text-pr-merged"],
]);

const hasIcon = (name: string): name is keyof typeof icons => Object.hasOwn(icons, name);

function SidebarRefLinkRow(props: {
  item: SidebarRefLink;
  directory: string | null;
  open: (url: string, event: TrackerItemEvent) => void;
  testID?: string;
}) {
  const hovered = signal(false);
  const repository = useHook(() => useOutsideRepository(props.item.url, props.directory));
  const enabled = () => Boolean(props.item.url);
  const colorClass = () => props.item.color ? COLOR_CLASSES.get(props.item.color) : "text-muted-foreground";
  const icon = () => {
    const name: string = props.item.icon;
    return hasIcon(name) ? name : undefined;
  };
  const customColor = () => !colorClass() ? props.item.color || undefined : undefined;
  const headingStyle = (): TextStyle => ({
    color: customColor(),
    textDecorationLine: enabled() && hovered() ? "underline" : "none",
  });
  const titleClass = () => {
    const firstLetter = props.item.title?.match(/\p{L}/u)?.[0];
    if (!firstLetter) return "ps-[18px]";
    return hasRightToLeftText(firstLetter) ? "pr-[18px]" : "pl-[18px]";
  };
  const name = () => [
    props.item.label,
    repository() && `· ${repository()}`,
    props.item.status && `· ${props.item.status}`,
    props.item.title,
  ].filter(Boolean).join(" ");
  const press = ({ modifiers }: PressEvent) => {
    const { url } = props.item;
    if (url) props.open(url, {
      metaKey: modifiers.platform,
      ctrlKey: modifiers.control,
      shiftKey: modifiers.shift,
      altKey: modifiers.alt,
    });
  };

  return (
    <View
      testID={props.testID}
      class={`min-w-0 flex-col rounded-[4px] text-start cursor-pointer disabled:cursor-default ${FOCUS_FILL} ${colorClass() ?? ""}`}
      role="button"
      accessibilityLabel={name()}
      disabled={!enabled()}
      focusable={enabled()}
      onPress={press}
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
    >
      <View class="min-w-0 flex-row items-center gap-1.5">
        {(() => {
          const name = icon();
          if (!name) return <View class="size-3 shrink-0" />;
          const tintColor = customColor();
          return tintColor
            ? <Image src={icons[name]} class="size-3 shrink-0" style={{ tintColor }} />
            : <Icon name={name} class="size-3" />;
        })()}
        <View class="min-w-0 shrink flex-row items-baseline gap-1 whitespace-nowrap">
          <Text testID={props.testID && `${props.testID}-label`} class="shrink-0" style={headingStyle()}>{props.item.label}</Text>
          {repository() ? <Text class="shrink-0" style={headingStyle()}>·</Text> : null}
          {repository() ? <Text testID={props.testID && `${props.testID}-repository`} class="min-w-0 shrink truncate" style={headingStyle()}>{repository()}</Text> : null}
          {props.item.status ? <Text testID={props.testID && `${props.testID}-status`} class="shrink-0" style={headingStyle()}>{`· ${props.item.status}`}</Text> : null}
        </View>
      </View>
      {props.item.title ? (
        <Text testID={props.testID && `${props.testID}-title`} class={`min-w-0 truncate text-start text-muted-foreground ${titleClass()}`}>{props.item.title}</Text>
      ) : null}
    </View>
  );
}

function openExternalTrackerUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return;
  }
  if (url.protocol === "http:" || url.protocol === "https:") void openUrl(url.href).catch(() => undefined);
}

export function SidebarRefLinks(props: SidebarRefLinksProps) {
  return (
    <View testID={props.testID} class="min-w-0 flex-col gap-1">
      {props.items.map((item) => (
        <SidebarRefLinkRow
          item={item}
          directory={props.directory}
          open={(url, event) => {
            if (props.openTrackerItem) props.openTrackerItem(url, props.directory, event);
            else openExternalTrackerUrl(url);
          }}
          testID={props.testID ? `${props.testID}-${item.key}` : undefined}
        />
      ))}
    </View>
  );
}
