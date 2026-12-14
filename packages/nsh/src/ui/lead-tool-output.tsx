import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { leadBriefReadSchema, leadBriefSavedSchema, leadDigestSchema, readLeadBriefCall, readLeadDigestView } from "@/components/chat/message/parts/openChamberToolEnvelope";
import type { OpenChamberEnvelope } from "@/components/chat/message/parts/openChamberToolEnvelope";
import type { ToolInput } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { snapshot } from "../state/bind";
import { Actions, Section, Warning } from "./tool-result-parts";

const META = "text-[12.5px] leading-[18px]";

export type LeadToolOutputProps = {
  envelope: OpenChamberEnvelope;
  input: ToolInput | undefined;
  directory: string;
  isMobile: boolean;
  rawToggle: JSX.Element;
  panelsAvailable?: boolean;
  testID?: string;
};

function StrandChange(props: { id: string; text: string | undefined; closed: boolean }) {
  return (
    <View class="min-w-0 gap-0.5">
      <Text class={`${META} text-muted-foreground`}>{props.closed ? t("chat.toolPart.openchamber.lead.strandClosed", { id: props.id }) : props.id}</Text>
      {!props.closed && props.text ? <Text class={`${META} whitespace-pre-wrap text-foreground`}>{props.text}</Text> : null}
    </View>
  );
}

function LeadBriefBody(props: { data: unknown; input: ToolInput | undefined; directory: string; panels: boolean; rawToggle: JSX.Element }) {
  const saved = leadBriefSavedSchema.safeParse(props.data);
  const read = leadBriefReadSchema.safeParse(props.data);
  const call = readLeadBriefCall(props.input);
  const file = saved.data?.file ?? read.data?.file;
  const size = saved.data ?? (read.data && !read.data.empty ? { length: read.data.length ?? read.data.brief.trim().length, limit: read.data.limit } : null);
  const strands = saved.success ? call.strands : (read.data?.strands ?? []);
  const brief = saved.success ? call.brief : read.data?.brief;
  return (
    <>
      {read.data?.empty ? <Text class={`${META} text-muted-foreground`}>{t("chat.toolPart.openchamber.lead.briefEmpty")}</Text> : null}
      {saved.success && call.edits.length > 0
        ? call.edits.map((edit) => (
          <View class="min-w-0 gap-0.5">
            <Text class={`${META} whitespace-pre-wrap text-muted-foreground line-through`}>{edit.find}</Text>
            {edit.replace ? <Text class={`${META} whitespace-pre-wrap text-foreground`}>{edit.replace}</Text> : null}
          </View>
        ))
        : brief?.trim() ? <Text class={`${META} whitespace-pre-wrap text-foreground`}>{brief.trim()}</Text> : null}
      {strands.map((strand) => <StrandChange id={strand.id} text={strand.text} closed={"close" in strand && strand.close === true} />)}
      {size ? (
        <Text class={`${META} text-muted-foreground`}>
          {t("chat.toolPart.openchamber.lead.briefSize", { length: String(size.length), limit: String(size.limit) })}
        </Text>
      ) : null}
      <Actions
        rawToggle={props.rawToggle}
        open={props.panels && file && props.directory
          ? { label: t("chat.toolPart.openchamber.open.brief"), icon: "file-text", onOpen: () => snapshot(useUIStore).openContextFile(props.directory, file) }
          : null}
      />
    </>
  );
}

function DigestLines(props: { label: string; items: string[] }) {
  return (
    <>
      {props.items.length === 0 ? null : (
        <Section label={props.label}>
          <View class="min-w-0 gap-0.5">
            {props.items.map((item) => <Text class={`${META} text-foreground`}>{item}</Text>)}
          </View>
        </Section>
      )}
    </>
  );
}

function LeadDigestBody(props: { data: unknown; input: ToolInput | undefined; rawToggle: JSX.Element }) {
  const parsed = leadDigestSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const digest = readLeadDigestView(parsed.data, props.input);
  return (
    <>
      {digest.questions.length > 0 ? (
        <Section label={t("chat.leadDigest.needsYou")}>
          <View class="min-w-0 gap-1">
            {digest.questions.map(({ id, closed, title, question, options, recommended }) => (
              <View class={`min-w-0 ${META}`}>
                {closed ? (
                  <Text class="text-muted-foreground">{t("chat.toolPart.openchamber.lead.digestItemClosed", { id })}</Text>
                ) : (
                  <>
                    <Text class="text-foreground">{title}</Text>
                    {question ? <Text class="text-foreground">{question}</Text> : null}
                    {options.length > 0 ? (
                      <Text class="text-muted-foreground">
                        {options.map(({ label }) => (label === recommended ? `${label} (${t("chat.leadDigest.recommended")})` : label)).join(" · ")}
                      </Text>
                    ) : null}
                  </>
                )}
              </View>
            ))}
          </View>
        </Section>
      ) : null}
      <DigestLines label={t("chat.leadDigest.suggestions")} items={digest.suggestions} />
      <DigestLines label={t("chat.leadDigest.news")} items={digest.news} />
      {digest.tracks.length > 0 ? (
        <Section label={t("chat.leadDigest.now")}>
          <View class="min-w-0 gap-0.5">
            {digest.tracks.map(({ id, closed, title, line }) => (
              <Text class={META}>
                {closed ? <Text class="text-muted-foreground">{t("chat.toolPart.openchamber.lead.digestItemClosed", { id })}</Text> : (
                  <>
                    {title ? <Text class="text-foreground">{title}</Text> : null}
                    {title && line ? " " : null}
                    <Text class={title ? "text-muted-foreground" : "text-foreground"}>{line}</Text>
                  </>
                )}
              </Text>
            ))}
          </View>
        </Section>
      ) : null}
      {digest.answeredRemoved.length > 0 ? (
        <Text class={`${META} text-muted-foreground`}>{t("chat.toolPart.openchamber.lead.answeredRemoved", { ids: digest.answeredRemoved.join(", ") })}</Text>
      ) : null}
      <Warning text={digest.dropped.length > 0 ? t("chat.toolPart.openchamber.lead.dropped", { items: digest.dropped.join("; ") }) : undefined} />
      <Actions rawToggle={props.rawToggle} />
    </>
  );
}

export function LeadToolOutput(props: LeadToolOutputProps) {
  const panels = () => props.panelsAvailable ?? !props.isMobile;
  return (
    <>
      {props.envelope.action === "lead.brief"
        ? <LeadBriefBody data={props.envelope.data} input={props.input} directory={props.directory} panels={panels()} rawToggle={props.rawToggle} />
        : <LeadDigestBody data={props.envelope.data} input={props.input} rawToggle={props.rawToggle} />}
    </>
  );
}
