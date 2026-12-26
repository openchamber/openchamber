import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { directionLabel, leadPresentation } from "@/components/chat/column/leadPresentation";
import { useDirection, type DirectionPreview, type OverviewState } from "@/components/chat/column/useOverview";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { Icon } from "../../ui/icon";
import { LeadFooter } from "../../ui/lead-footer";
import { AUTO, LEAD_LABEL, LEAD_META, LEAD_MICRO, LeadSection } from "../../ui/lead-section";
import { SimpleMarkdownRenderer } from "../../ui/markdown-renderer";
import { ResizableSidebarColumn } from "../../ui/resizable-sidebar-column";
import { rowTooltip } from "../../ui/row-tooltip";
import { ScrollableOverlay } from "../../ui/scrollable-overlay";
import { Spinner } from "../../ui/spinner";
import { LeadBrief } from "./lead-brief";
import { leadDate } from "./lead-date";
import { DirectionMark, LeadResults } from "./lead-results";

type Selection = "overview" | "questions" | "brief" | { id: string };

const SIDEBAR_WIDTH = 244;
const WIDE = 680;
const STAYS_WIDE = 640;
const ROW = "min-h-8 w-full min-w-0 flex-row items-center gap-1.5 rounded-md px-2 py-1 transition-colors focus-visible:bg-interactive-hover/50 pointer-coarse:min-h-11";
const clampWidth = (value: number) => Math.max(200, Math.min(360, value));
const rowClass = (current: boolean) => cx(ROW, current ? "bg-interactive-selection text-interactive-selection-foreground" : "text-foreground/80 hover:bg-interactive-hover/50 hover:text-foreground");

function DirectionRow(props: { item: DirectionPreview; selected: boolean; list: boolean; intro: string; onPress: () => void; testID?: string }) {
  const label = () => directionLabel(props.item);
  const line = () => {
    const text = props.item.line.trim();
    return !props.list && text && text !== label() && text !== props.intro ? text : "";
  };
  return (
    <View testID={props.testID} role="button" accessibilityLabel={label()} accessibilityState={{ selected: props.selected }} onPress={props.onPress}
      class={cx(rowClass(props.selected), !props.list && "items-start py-1.5")}>
      <DirectionMark closed={props.item.state === "closed"} class={props.list ? "" : "mt-1"} />
      <View class="min-w-0 flex-1">
        <Text tooltip={rowTooltip(label())} class={LEAD_META} style={{ ...AUTO, numberOfLines: 2 }}>{label()}</Text>
        <If when={line()}>{(text) => <Text class={cx(LEAD_META, "text-muted-foreground")} style={{ ...AUTO, numberOfLines: 2 }}>{text()}</Text>}</If>
      </View>
      <If when={!props.list}><Icon name="arrow-right-s" class="mt-0.5 size-3.5 shrink-0 text-muted-foreground rtl:rotate-180" /></If>
    </View>
  );
}

function Directions(props: { directions: readonly DirectionPreview[]; selected?: string; select: (next: Selection) => void; list?: boolean; intro?: string; testID?: string }) {
  const of = (state: DirectionPreview["state"]) => props.directions.filter((item) => item.state === state);
  const rows = (state: DirectionPreview["state"]) => (
    <Each of={of(state)} key={(item) => item.id}>
      {(item) => (
        <DirectionRow testID={props.testID ? `${props.testID}-${item().id}` : undefined} item={item()} selected={props.selected === item().id} list={props.list === true}
          intro={props.intro ?? ""} onPress={() => props.select({ id: item().id })} />
      )}
    </Each>
  );
  const heading = (state: DirectionPreview["state"]) => (
    <View class="flex-row items-center gap-1.5 px-2 pb-1">
      <Text role="header" class={cx(LEAD_META, "min-w-0 flex-1 text-muted-foreground")}>{t(state === "closed" ? "chat.todo.completed" : "chat.leadDigest.now")}</Text>
      <If when={props.list}><Text class={cx(LEAD_MICRO, "tabular-nums text-muted-foreground")}>{of(state).length}</Text></If>
    </View>
  );
  return (
    <>
      <If when={of("active").length > 0}><View>{heading("active")}{rows("active")}</View></If>
      <If when={of("closed").length > 0}>
        {props.list
          ? <View>{heading("closed")}{rows("closed")}</View>
          : <LeadSection testID={props.testID ? `${props.testID}-completed` : undefined} kind="completed" count={of("closed").length}>{() => rows("closed")}</LeadSection>}
      </If>
    </>
  );
}

export function LeadScope(props: {
  overview: OverviewState;
  sessionId: string;
  directory: string;
  onNavigate?: () => void;
  count: number;
  news: readonly { text: string; at: number }[];
  summaryTab: boolean;
  questions: () => JSX.Element;
  send: () => JSX.Element;
  children: () => JSX.Element;
  testID?: string;
}) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const available = signal(0);
  const wideEnough = signal(false);
  const sidebarWidth = signal(SIDEBAR_WIDTH);
  const selection = signal<Selection>("overview");
  const mobile = select(useUIStore, (state) => state.isMobile);
  const wide = () => !mobile() && wideEnough();
  const directions = memo(() => props.overview.data?.directions ?? []);
  const direction = memo(() => {
    const current = selection();
    return current === "overview" || current === "brief" || current === "questions" ? undefined : directions().find((item) => item.id === current.id);
  });
  const loaded = useHook(() => useDirection(props.sessionId, props.directory, direction()?.id, props.overview.data));
  const detail = () => (direction() ? loaded().detail : undefined);
  const failed = () => Boolean(direction()) && loaded().failed;
  const view = memo(() => {
    const picked = direction();
    if (picked) return `direction:${picked.id}`;
    const current = selection();
    if (current === "questions" && props.count > 0) return "questions";
    return current === "brief" ? "brief" : "overview";
  });
  const stats = () => direction()?.stats ?? props.overview.data?.stats;
  const presentation = memo(() => leadPresentation(props.overview.data, props.news));
  const intro = () => presentation().summary || presentation().fallback;
  const refreshing = () => props.overview.busy === "refresh" || Boolean(props.overview.data?.refresh.running && !props.overview.failed);
  const introTitle = () => t(presentation().summary ? "chat.questionCard.summaryTab" : presentation().at ? "gitView.stashes.latestLabel" : "lead.results");
  const back = () => selection.set("overview");
  const shownOverview = (): OverviewState => (failed() ? { ...props.overview, failed: true, data: detail() ? props.overview.data : undefined } : props.overview);

  const content = (shown: string) => {
    if (shown === "brief") return <LeadBrief testID={id("brief")} sessionId={props.sessionId} directory={props.directory} />;
    if (shown === "questions") return <View class="gap-4">{props.questions()}</View>;
    const overall = shown === "overview";
    return (
      <View class="gap-4">
        <If when={overall && intro()}>
          <View testID={id("intro")} class="gap-2 rounded-[10.4px] bg-oc-tile px-4 py-[14.4px]">
            <View class="flex-row items-center gap-2">
              <If when={!(props.summaryTab && presentation().summary)}>
                <Text role="header" class={cx(LEAD_META, "font-semibold text-foreground")}>{introTitle()}</Text>
              </If>
              <If when={refreshing()}><Spinner class="size-3.5 text-muted-foreground" /></If>
              <View class="flex-1" />
              <If when={presentation().at}>{(at) => <Text class={cx(LEAD_MICRO, "shrink-0 tabular-nums text-muted-foreground")}>{leadDate(at())}</Text>}</If>
            </View>
            <SimpleMarkdownRenderer content={intro()} className={cx(LEAD_LABEL, "text-foreground")} enableFileReferences={false} />
          </View>
        </If>
        {overall ? props.questions() : null}
        {overall ? props.children() : null}
        <If when={!overall && !detail() && !failed()}><Spinner class="size-4" /></If>
        <If when={overall || detail() || failed()}>
          <LeadResults testID={id("results")} sessionId={props.sessionId} directory={props.directory} overview={shownOverview()} direction={detail()}
            presentation={presentation()} onNavigate={props.onNavigate}>
            {overall ? <View class="gap-0"><Directions testID={id("direction")} directions={directions()} select={selection.set} intro={intro()} /></View> : null}
          </LeadResults>
        </If>
      </View>
    );
  };

  return (
    <View testID={props.testID} class="min-h-0 flex-1 flex-row" onLayout={({ bounds }) => {
      available.set(bounds.size.width);
      wideEnough.set(bounds.size.width >= (wideEnough() ? STAYS_WIDE : WIDE));
    }}>
      <If when={wide()}>
        <ResizableSidebarColumn testID={id("sidebar")} width={sidebarWidth()} onWidthChange={sidebarWidth.set} clamp={clampWidth} defaultWidth={SIDEBAR_WIDTH}
          minWidth={200} minContentWidth={400} containerWidth={available()} label={t("walkthrough.toc.resize")} class="border-e border-oc-edge-strong">
          <ScrollableOverlay outerClass="min-h-0 flex-1">
            <View role="navigation" accessibilityLabel={t("lead.directions")} class="gap-4 px-1.5 py-2">
              <View>
                <View testID={id("nav-all")} role="button" accessibilityState={{ selected: view() === "overview" }} onPress={back} class={rowClass(view() === "overview")}>
                  <Icon name="stack" class="size-3.5 shrink-0" />
                  <Text class={LEAD_META}>{t("lead.all")}</Text>
                </View>
                <View testID={id("nav-brief")} role="button" accessibilityState={{ selected: view() === "brief" }} onPress={() => selection.set("brief")} class={rowClass(view() === "brief")}>
                  <Icon name="file-text" class="size-3.5 shrink-0" />
                  <Text class={LEAD_META}>{t("lead.brief")}</Text>
                </View>
                <If when={props.count > 0}>
                  <View testID={id("nav-questions")} role="button" accessibilityState={{ selected: view() === "questions" }} onPress={() => selection.set("questions")} class={rowClass(view() === "questions")}>
                    <Icon name="question" class="size-3.5 shrink-0 text-status-warning" />
                    <Text class={cx(LEAD_META, "min-w-0 flex-1")}>{t("chat.leadDigest.needsYou")}</Text>
                    <Text class={cx(LEAD_META, "text-status-warning")}>{props.count}</Text>
                  </View>
                </If>
              </View>
              <Directions testID={id("nav")} directions={directions()} select={selection.set} selected={direction()?.id} list />
            </View>
          </ScrollableOverlay>
        </ResizableSidebarColumn>
      </If>
      <View class="min-h-0 min-w-0 flex-1 flex-col">
        <If when={!wide() && view() !== "overview"}>
          <View class="shrink-0 items-start px-2 pt-1">
            <Button testID={id("back")} size="sm" variant="ghost" onPress={back}>
              <Icon name="arrow-left" class="size-4 rtl:rotate-180" />
              <Text>{t("lead.all")}</Text>
            </Button>
          </View>
        </If>
        <Each of={[view()]} key={(shown) => shown}>
          {(shown) => (
            <ScrollableOverlay testID={id("body")} outerClass="min-h-0 flex-1">
              <View class="px-3 py-3">{content(shown())}</View>
            </ScrollableOverlay>
          )}
        </Each>
        <If when={view() === "overview" || view() === "questions"}>{props.send()}</If>
        <If when={stats()}>{(current) => <LeadFooter testID={id("footer")} stats={current()} />}</If>
      </View>
    </View>
  );
}
