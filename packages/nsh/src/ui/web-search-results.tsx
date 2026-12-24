import { Image, signal, Text, View } from "nsh";

import type { WebSearchOutput, WebSearchResult } from "@/lib/opencode/websearch";
import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleDateString } from "../lib/i18n/intl";
import { ChatExternalLink } from "./chat-external-link";
import { Icon } from "./icon";

export type WebSearchResultsProps = {
  output: WebSearchOutput;
  providerId: string | null;
  providerName?: string | null;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export const formatPublished = (iso: string): string | null => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  return dateToLocaleDateString(date, currentIntlLocale(), { year: "numeric", month: "short", day: "numeric" });
};

const originOf = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

function SiteIcon(props: { url: string; testID?: string }) {
  const failed = signal(false);
  return () => {
    const origin = originOf(props.url);
    if (!origin || failed()) return <Icon testID={props.testID} name="global" class="size-3.5 text-muted-foreground" />;
    return (
      <Image
        testID={props.testID}
        src={`${origin}/favicon.ico`}
        accessibilityElementsHidden
        class="size-3.5 rounded-sm"
        onError={() => failed.set(true)}
      />
    );
  };
}

function ResultCard(props: { result: WebSearchResult; testID?: string }) {
  return () => {
    const { result } = props;
    const published = result.published ? formatPublished(result.published) : null;
    const snippet = result.snippet?.replace(/\s+/g, " ").trim() ?? "";
    return (
      <ChatExternalLink
        testID={props.testID}
        href={result.url}
        class="group min-w-0 flex-row gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-interactive-hover/30"
      >
        <View class="mt-1 size-3.5 shrink-0 items-center justify-center">
          <SiteIcon testID={part(props.testID, "icon")} url={result.url} />
        </View>
        <View class="min-w-0 flex-1">
          <Text testID={part(props.testID, "title")} class="truncate text-[12.5px] leading-[18px] font-medium text-foreground group-hover:underline">
            {result.title ?? result.host}
          </Text>
          <View class="min-w-0 flex-row items-center gap-1.5">
            <Text testID={part(props.testID, "host")} class="truncate text-[12px] leading-[17px] text-muted-foreground">{result.host}</Text>
            {published ? (
              <Text testID={part(props.testID, "published")} class="shrink-0 text-[12px] leading-[17px] tabular-nums text-muted-foreground">{published}</Text>
            ) : null}
          </View>
          {snippet ? (
            <Text testID={part(props.testID, "snippet")} style={{ numberOfLines: 2 }} class="mt-0.5 text-[12.5px] leading-[18px] text-muted-foreground">
              {snippet}
            </Text>
          ) : null}
        </View>
      </ChatExternalLink>
    );
  };
}

export function WebSearchResults(props: WebSearchResultsProps) {
  return () => {
    const providerName = props.providerId ? (props.providerName ?? props.providerId) : null;
    const output = props.output;
    return (
      <View testID={props.testID} class="w-full min-w-0 gap-1">
        {output.kind === "empty" ? (
          <Text testID={part(props.testID, "empty")} class="px-2 text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.webSearch.noResults")}</Text>
        ) : (
          <View role="list" class="gap-0.5">
            {output.results.map((result, index) => <ResultCard testID={part(props.testID, `result-${index}`)} result={result} />)}
          </View>
        )}
        {providerName ? (
          <Text testID={part(props.testID, "provider")} class="px-2 text-[12px] leading-[17px] text-muted-foreground">
            {t("chat.webSearch.provider", { provider: providerName })}
          </Text>
        ) : null}
      </View>
    );
  };
}
