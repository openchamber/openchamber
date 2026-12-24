import { signal, Text, View } from "nsh";
import { z } from "zod";

import { useLeadReads, useLeadVisible } from "@/hooks/useLeadOverview";
import { runtimeFetch } from "@/lib/runtime-fetch";

import { t } from "../../lib/i18n";
import { useHook } from "../../state/hooks/use-hook";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { LEAD_LABEL } from "../../ui/lead-section";
import { SimpleMarkdownRenderer } from "../../ui/markdown-renderer";
import { Spinner } from "../../ui/spinner";

const responseSchema = z.object({ sessionId: z.string(), brief: z.string().nullable() });

export function LeadBrief(props: { sessionId: string; directory: string; testID?: string }) {
  const { sessionId, directory } = props;
  const content = signal<string | null | undefined>(undefined);
  const failed = signal(false);
  let request: AbortController | null = null;
  const abort = () => request?.abort();
  const read = async () => {
    const controller = new AbortController();
    request = controller;
    const { signal: stopped } = controller;
    try {
      const response = await runtimeFetch("/api/openchamber/control", {
        method: "POST", signal: stopped, directory, headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "lead.readBrief", input: { sessionId } }),
      });
      if (!response.ok) throw new Error(`Brief: ${response.status}`);
      const data = responseSchema.parse(await response.json());
      if (data.sessionId !== sessionId) throw new Error("Unexpected lead");
      if (stopped.aborted) return;
      content.set(data.brief);
      failed.set(false);
    } catch {
      if (!stopped.aborted) failed.set(true);
    }
  };
  const reload = useHook(() => useLeadReads(sessionId, directory, useLeadVisible(), read, abort, "lead-brief-changed"));
  return (
    <View testID={props.testID} accessibilityLabel={t("lead.brief")}>
      <If when={failed()}>
        <View accessibilityLiveRegion="polite" class="flex-row items-center gap-2">
          <Text class={cx(LEAD_LABEL, "text-muted-foreground")}>{t("filesView.error.readFileFailed")}</Text>
          <Button size="xs" variant="outline" label={t("contextPanel.preview.actions.retry")} onPress={() => reload()()} />
        </View>
      </If>
      <If when={content()?.trim() ? content() : undefined}>{(text) => <SimpleMarkdownRenderer content={text()} enableFileReferences={false} />}</If>
      <If when={!failed() && content() === undefined}><Spinner class="size-4" /></If>
      <If when={!failed() && content() !== undefined && !content()?.trim()}>
        <Text class={cx(LEAD_LABEL, "text-muted-foreground")}>{t("chat.toolPart.openchamber.lead.briefEmpty")}</Text>
      </If>
    </View>
  );
}
