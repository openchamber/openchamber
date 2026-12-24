import { computed, Scroll, signal, Text, View } from "nsh";
import { TextView } from "nsh/base";

import { formatCanaryBuild, parseCanaryVersion } from "@/lib/updateChannel";
import type { UpdateMessage } from "./index";

type Group = { heading: string; bullets: string[] };
type Section = { version: string; date: string; content: string };
const GROUP_LABELS = new Map([
  ["New", "releaseNotes.group.new"],
  ["Improvements", "releaseNotes.group.improvements"],
  ["Fixes", "releaseNotes.group.fixes"],
  ["SDK", "releaseNotes.group.sdk"],
  ["Misc", "releaseNotes.group.misc"],
]);

function sectionsOf(body: string): Section[] {
  const pattern = /^## \[(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\] - (\d{4}-\d{2}-\d{2})[ \t]*$/gm;
  const matches = [...body.matchAll(pattern)];
  return matches.map((match, index) => ({
    version: match[1],
    date: match[2],
    content: body.slice(match.index + match[0].length, matches[index + 1]?.index).trim(),
  })).sort((a, b) => {
    const left = a.version.split(".");
    const right = b.version.split(".");
    for (let i = 0; i < 3; i++) {
      const difference = Number.parseInt(right[i], 10) - Number.parseInt(left[i], 10);
      if (difference) return difference;
    }
    return 0;
  });
}

function groupNotes(content: string, canary: boolean) {
  const groups: Group[] = [];
  const intro: string[] = [];
  let title: string | undefined;
  for (const line of content.split("\n").map((item) => item.trimEnd()).filter(Boolean)) {
    const heading = /^### (.+)$/.exec(line)?.[1];
    const group = groups.at(-1);
    if (heading) {
      if (!canary && !GROUP_LABELS.has(heading)) return null;
      groups.push({ heading, bullets: [] });
    } else if (group) {
      if (!line.startsWith("- ")) return null;
      group.bullets.push(line);
    } else if (canary) {
      return null;
    } else if (!intro.length && !title && /^\*\*.+\*\*$/.test(line)) {
      title = line.slice(2, -2);
    } else {
      intro.push(line);
    }
  }
  const filled = canary ? groups : groups.filter((group) => group.bullets.length);
  return filled.length ? { title, intro: intro.join("\n\n"), groups: filled } : null;
}

type NotesProps = {
  body: string;
  t: UpdateMessage;
  locale?: string;
  onLink?: (url: string) => void;
};

const GROUP_HEADING = "text-xs font-medium tracking-wide text-muted-foreground uppercase";

function groupLabel(heading: string, t: UpdateMessage) {
  const key = GROUP_LABELS.get(heading);
  return key ? t(key) : heading;
}

function Markdown(props: { text: string; onLink?: NotesProps["onLink"] }) {
  const formatted = () => props.text.replace(/(^|[^a-zA-Z0-9])@([a-zA-Z0-9-]+)/g, "$1[@$2](https://github.com/$2)");
  return <TextView class="text-[14px] leading-[23px] text-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[26px]" markdown={formatted()} onLinkPress={({ url }) => props.onLink?.(url)} />;
}

function NotesButton(props: { label: string; expanded?: boolean; onPress: () => void }) {
  return (
    <View role="button" onPress={props.onPress} accessibilityState={{ expanded: props.expanded }} class="self-start">
      <Text class="text-[12.5px] text-primary-base hover:underline">{props.label}</Text>
    </View>
  );
}

function NotesGroup(props: { group: Group; canary: boolean; t: UpdateMessage; onLink?: NotesProps["onLink"] }) {
  const expanded = signal(false);
  const limit = () => props.canary ? 8 : 3;
  const hidden = () => props.group.bullets.length - limit();
  return (
    <View class="gap-1.5">
      <Text role="header" class={GROUP_HEADING}>
        {props.canary ? props.group.heading : groupLabel(props.group.heading, props.t)}
      </Text>
      {props.group.bullets.length
        ? <Markdown text={(expanded() ? props.group.bullets : props.group.bullets.slice(0, limit())).join("\n")} onLink={props.onLink} />
        : null}
      {hidden() > 0 ? (
        <NotesButton
          label={expanded() ? props.t("updateDialog.changelog.showLess") : props.t("updateDialog.changelog.showMore", { count: hidden() })}
          expanded={expanded()}
          onPress={() => expanded.set(!expanded())}
        />
      ) : null}
    </View>
  );
}

function NotesSection(props: Omit<NotesProps, "body"> & { section: Section; sections: Section[]; last: boolean }) {
  const canary = computed(() => parseCanaryVersion(props.section.version));
  const notes = computed(() => groupNotes(props.section.content, !!canary()));
  const unfolded = signal(false);
  const dateLabel = () => {
    const locale = props.locale ?? "en";
    const build = canary();
    if (build) {
      const beside = props.sections.filter((section) => section !== props.section).map((section) => parseCanaryVersion(section.version))
        .find((other) => other?.builtOn.getTime() === build.builtOn.getTime());
      return formatCanaryBuild(build, locale, beside);
    }
    const date = new Date(`${props.section.date}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? props.section.date
      : new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(date);
  };
  const changeCount = () => {
    const count = notes()?.groups.reduce((total, group) => total + group.bullets.length, 0) ?? 0;
    return props.t(count === 1 ? "updateDialog.changelog.changeCountSingle" : "updateDialog.changelog.changeCountPlural", { count });
  };
  const folded = () => !canary() && !unfolded() && (notes()?.groups.length ?? 0) > 1;

  return (
    <View class={`gap-3 p-4 ${props.last ? "" : "border-b border-border"}`}>
      <View class="flex-row flex-wrap items-center gap-3">
        <Text class="rounded bg-primary-base/10 px-1.5 py-0.5 font-mono text-[13.5px] leading-[20px] text-primary-base">
          {canary() && notes() ? props.t("updateDialog.canary.night", { date: dateLabel() }) : `v${props.section.version}`}
        </Text>
        <Text class="text-sm font-medium text-muted-foreground">{canary() && notes() ? changeCount() : dateLabel()}</Text>
      </View>
      {notes() ? (
        <>
          {notes()?.title ? <Text class="text-[13.5px] font-semibold">{notes()?.title}</Text> : null}
          {notes()?.intro ? <Markdown text={notes()?.intro ?? ""} onLink={props.onLink} /> : null}
          <Each of={folded() ? notes()?.groups.slice(0, 1) : notes()?.groups}>
            {(group) => <NotesGroup group={group()} canary={!!canary()} t={props.t} onLink={props.onLink} />}
          </Each>
          {folded() ? (
            <View class="flex-row flex-wrap items-center gap-2">
              <Text class="text-[12.5px] text-muted-foreground">
                {notes()?.groups.slice(1).map((group) => `${groupLabel(group.heading, props.t)} ${group.bullets.length}`).join(" · ")}
              </Text>
              <NotesButton label={props.t("releaseNotes.showAll")} onPress={() => unfolded.set(true)} />
            </View>
          ) : null}
        </>
      ) : <Markdown text={props.section.content} onLink={props.onLink} />}
    </View>
  );
}

function rawNotes(body: string) {
  const parts: { heading?: string; text: string[] }[] = [];
  let fenced = false;
  for (const line of body.trim().split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? undefined : /^### (.+)$/.exec(line)?.[1].replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "");
    if (heading) parts.push({ heading, text: [] });
    else if (parts.length) parts[parts.length - 1].text.push(line);
    else parts.push({ text: [line] });
  }
  return parts.map(({ heading, text }) => ({ heading, text: text.join("\n").trim() }));
}

function RawNotes(props: { body: string; onLink?: NotesProps["onLink"] }) {
  return (
    <View class="gap-4 p-4">
      <Each of={rawNotes(props.body)}>
        {(part) => (
          <View class="gap-2.5">
            {part().heading ? <Text role="header" class={GROUP_HEADING}>{part().heading}</Text> : null}
            {part().text ? <Markdown text={part().text} onLink={props.onLink} /> : null}
          </View>
        )}
      </Each>
    </View>
  );
}

export function UpdateNotes(props: NotesProps) {
  const sections = computed(() => sectionsOf(props.body));
  return (
    <Scroll class="max-h-[400px] rounded-lg border border-border bg-surface-elevated/20" scrollbar={false}>
      {sections().length ? (
        <Each of={sections()}>
          {(section, index) => <NotesSection section={section()} sections={sections()} last={index() === sections().length - 1}
            t={props.t} locale={props.locale} onLink={props.onLink} />}
        </Each>
      ) : <RawNotes body={props.body} onLink={props.onLink} />}
    </Scroll>
  );
}
