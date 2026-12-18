import { effect, signal, Text, View } from "nsh";
import { z } from "zod";

import { BlockLine } from "./block-line";
import { ChatExternalLink } from "./chat-external-link";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type JsonSummaryViewProps = {
  data: unknown;
  openChatLink?: (url: string) => void;
  testID?: string;
};

type Path = readonly (string | number)[];
type DisclosureState = Map<string, { path: Path; expanded: boolean }>;
type ValueProps = {
  value: unknown;
  label?: string;
  path: Path;
  root: JsonSummaryViewProps;
  disclosures: DisclosureState;
};

const IDENTITY_KEYS = new Set(["id", "identifier", "title", "name"]);
const META = "text-[12.5px] leading-[18px]";

const recordSchema = z.custom<object>((value) => Object(value) === value && !Array.isArray(value) && !(value instanceof Function));
const stringSchema = z.string();
const identitySchema = z.object({
  id: stringSchema.optional().catch(undefined),
  identifier: stringSchema.optional().catch(undefined),
  title: stringSchema.optional().catch(undefined),
  name: stringSchema.optional().catch(undefined),
});

const formatKey = (key: string) => key
  .replace(/([A-Z])/g, " $1")
  .replace(/[_-]/g, " ")
  .replace(/^./, (character) => character.toUpperCase());

function getIdentity(record: z.infer<typeof identitySchema>): string | null {
  const id = record.id ?? record.identifier;
  const title = record.title ?? record.name;
  if (id && title) return `${id} · ${title}`;
  return title || id || null;
}

function formatObjectPreview(entries: [string, unknown][]): string {
  const previewEntries = entries.slice(0, 2).map(([key, value]) => {
    let previewValue;
    const record = recordSchema.safeParse(value).data;
    if (record) previewValue = Object.keys(record).length ? "{…}" : "{}";
    else if (Array.isArray(value)) previewValue = value.length ? "[…]" : "[]";
    else previewValue = JSON.stringify(value);
    return `${key}: ${previewValue ?? "null"}`;
  });
  const preview = `{ ${previewEntries.join(", ")}${entries.length > 2 ? ", …" : ""} }`;
  const characters = Array.from(preview);
  return characters.length > 96 ? `${characters.slice(0, 93).join("").trimEnd()}…` : preview;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function hasSection(root: JsonSummaryViewProps, path: Path): boolean {
  let value = root.data;
  for (const segment of path) {
    if (String(segment) !== segment) {
      if (!Array.isArray(value) || !Object.hasOwn(value, segment)) return false;
      value = value[Number(segment)];
    } else {
      const record = recordSchema.safeParse(value).data;
      const entry = record && Object.entries(record).find(([key]) => key === segment);
      if (!entry) return false;
      value = entry[1];
    }
  }
  return Array.isArray(value) || (path.length > 0 && recordSchema.safeParse(value).success);
}

function nodeID(props: Pick<ValueProps, "path" | "root">, part: string): string | undefined {
  const root = props.root.testID;
  if (!root) return undefined;
  const path = props.path.map((segment) => String(segment) !== segment
    ? String(segment)
    : `field-${encodeURIComponent(JSON.stringify(segment).slice(1, -1)).replaceAll("-", "%2D")}`);
  return [root, ...path, part].join("-");
}

function JsonSummarySection(props: ValueProps & { summary: string; preview?: string; items: [string | number, unknown][] }) {
  const path = props.path;
  const key = JSON.stringify(path);
  const initiallyOpen = path.length < 2;
  const expanded = signal(props.disclosures.get(key)?.expanded ?? initiallyOpen);
  const toggle = () => {
    const next = !expanded();
    if (next === initiallyOpen) props.disclosures.delete(key);
    else props.disclosures.set(key, { path, expanded: next });
    expanded.set(next);
  };
  const label = () => !expanded() && props.preview
    ? (props.summary ? `${props.summary} · ${props.preview}` : props.preview)
    : props.summary || "{}";

  return (
    <View testID={nodeID(props, "section")}>
      <View
        testID={nodeID(props, "summary")}
        role="button"
        accessibilityLabel={label()}
        accessibilityState={{ expanded: expanded() }}
        onPress={toggle}
        class={`flex-row cursor-pointer items-center gap-1.5 py-1.5 ${META} text-foreground hover:text-muted-foreground ${FOCUS_FILL}`}
      >
        <Icon
          name="arrow-right-s"
          testID={nodeID(props, "chevron")}
          class={`size-3.5 shrink-0 rtl:-scale-x-100 transition-transform duration-150 ${expanded() ? "rotate-90 rtl:-rotate-90" : ""}`}
        />
        <Text class="min-w-0 shrink truncate font-medium">{label()}</Text>
      </View>
      <If when={expanded()}>
        <View class="relative ms-1 ps-3 pb-1" testID={nodeID(props, "body")}>
          <BlockLine bottomOffset={4} onToggle={toggle} stripTestID={nodeID(props, "line")} />
          <JsonSummaryItems {...props} items={props.items} />
        </View>
      </If>
    </View>
  );
}

function JsonSummaryItems(props: ValueProps & { items: [string | number, unknown][] }) {
  return (
    <View class="gap-1">
      <Each of={props.items} key={([key]) => key}>
        {(entry) => (
          <JsonSummaryValue
            root={props.root}
            disclosures={props.disclosures}
            path={[...props.path, entry()[0]]}
            label={stringSchema.safeParse(entry()[0]).data}
            value={entry()[1]}
          />
        )}
      </Each>
    </View>
  );
}

function JsonSummaryValue(props: ValueProps) {
  return () => {
    const { value, label, path } = props;
    if (Array.isArray(value)) {
      const summary = `${label ? `${formatKey(label)} ` : ""}(${value.length})`;
      return <JsonSummarySection {...props} summary={summary} items={value.flatMap((item, index) => [[index, item]])} />;
    }
    const record = recordSchema.safeParse(value).data;
    if (record) {
      const identity = getIdentity(identitySchema.parse(record));
      const entries = Object.entries(record).filter(([key]) => !IDENTITY_KEYS.has(key));
      if (path.length === 0) {
        return (
          <View class="gap-2">
            {identity ? <Text class={`${META} font-medium text-foreground`}>{identity}</Text> : null}
            <JsonSummaryItems {...props} items={entries} />
          </View>
        );
      }
      const summary = [label ? formatKey(label) : null, identity].filter(Boolean).join(" · ");
      return (
        <JsonSummarySection
          {...props}
          summary={summary}
          preview={entries.length ? formatObjectPreview(entries) : undefined}
          items={entries}
        />
      );
    }

    const url = stringSchema.safeParse(value).data;
    return (
      <View
        testID={nodeID(props, "row")}
        class={`grid gap-x-2 py-1 ${META}`}
        style={{ gridTemplateColumns: "minmax(6rem, auto) minmax(0, 1fr)" }}
      >
        {label ? (
          <Text
            testID={nodeID(props, "key")}
            class="truncate text-muted-foreground"
            tooltip={<TooltipContent><Text>{label}</Text></TooltipContent>}
          >
            {formatKey(label)}
          </Text>
        ) : <View />}
        {url && isHttpUrl(url) ? (
          <ChatExternalLink
            testID={nodeID(props, "link")}
            href={url}
            title={url}
            class={`truncate text-status-info underline underline-offset-2 hover:opacity-80 ${FOCUS_FILL}`}
            openChatLink={props.root.openChatLink}
          >
            <Text class="min-w-0 shrink truncate">{url}</Text>
          </ChatExternalLink>
        ) : (
          <Text testID={nodeID(props, "value")} class={`min-w-0 break-words ${value === null ? "text-muted-foreground" : "text-foreground"}`}>
            {String(value)}
          </Text>
        )}
      </View>
    );
  };
}

export function JsonSummaryView(props: JsonSummaryViewProps) {
  const disclosures: DisclosureState = new Map();
  effect(() => {
    const data = props.data;
    for (const [key, state] of disclosures) {
      if (!hasSection({ data }, state.path)) disclosures.delete(key);
    }
  });
  return (
    <View testID={props.testID}>
      <JsonSummaryValue value={props.data} path={[]} root={props} disclosures={disclosures} />
    </View>
  );
}
