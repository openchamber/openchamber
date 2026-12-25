import { Text, View } from "nsh";

import {
  browserInspectedSchema,
  browserScrolledSchema,
  browserSnapshotSchema,
  pageOpenedSchema,
  screenshotSchema,
} from "@/components/chat/message/parts/openChamberToolEnvelope";
import type { ToolPopupContent } from "@/components/chat/message/types";
import type { ToolPart } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { GeneratedImages } from "./generated-images";
import { Paragraph, type BodyProps } from "./open-chamber-tool-model";
import { Actions, Field, ListRow, Section, WebLinkRow } from "./tool-result-parts";

function PageLink(props: { url: string; title: string | undefined }) {
  return <WebLinkRow url={props.url} icon="global" primary={props.title || props.url} secondary={props.title ? props.url : undefined} />;
}

export function PageOpenedBody(props: BodyProps) {
  const parsed = pageOpenedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  return (
    <>
      <PageLink url={parsed.data.url} title={parsed.data.title} />
      <Actions />
    </>
  );
}

export function ScreenshotBody(props: BodyProps & { part: ToolPart; onShowPopup?: (content: ToolPopupContent) => void }) {
  const parsed = screenshotSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { path, url, title } = parsed.data;
  return (
    <>
      {url ? <PageLink url={url} title={title} /> : null}
      <GeneratedImages {...props.images} part={props.part} paths={[path]} directory={props.directory} isMobile={props.isMobile} onShowPopup={props.onShowPopup} />
      <Actions />
    </>
  );
}
export const viewportText = (viewport: { width: number | null; height: number | null } | undefined, fill: string): string | undefined => {
  if (!viewport) return undefined;
  return viewport.width && viewport.height ? `${viewport.width} × ${viewport.height}` : fill;
};

export function BrowserSnapshotBody(props: BodyProps) {
  const parsed = browserSnapshotSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { url, title, elements, viewport, consoleProblems } = parsed.data;
  const size = viewportText(viewport, t("chat.toolPart.openchamber.browser.viewportFill"));
  return (
    <>
      {url ? <PageLink url={url} title={title} /> : null}
      {size ? <Field label={t("chat.toolPart.openchamber.field.viewport")}>{size}</Field> : null}
      <Field label={t("chat.toolPart.openchamber.field.elements")}>{String(elements.length)}</Field>
      {consoleProblems && consoleProblems.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.browser.console")}>
          {consoleProblems.map((problem) => (
            <Paragraph class={problem.level === "error" ? "text-status-error" : "text-status-warning"}>{problem.message}</Paragraph>
          ))}
        </Section>
      ) : null}
      <Actions />
    </>
  );
}

export function BrowserElementBody(props: { label: string; target: string | undefined; url: string | undefined }) {
  return (
    <>
      {props.target ? <Field label={props.label}>{props.target}</Field> : null}
      {props.url ? <PageLink url={props.url} title={undefined} /> : null}
      <Actions />
    </>
  );
}

export function BrowserScrolledBody(props: BodyProps) {
  const parsed = browserScrolledSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { scrollY, maxScrollY, atTop, atBottom } = parsed.data;
  const position = atTop
    ? t("chat.toolPart.openchamber.browser.atTop")
    : atBottom
      ? t("chat.toolPart.openchamber.browser.atBottom")
      : t("chat.toolPart.openchamber.browser.scrollPosition", { position: Math.round(scrollY), max: Math.round(maxScrollY) });
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.position")}>{position}</Field>
      <Actions />
    </>
  );
}

export function BrowserInspectedBody(props: BodyProps) {
  const parsed = browserInspectedSchema.safeParse(props.data);
  if (!parsed.success) return null;
  const { selector, tag, label, styles } = parsed.data;
  const entries = Object.entries(styles);
  return (
    <>
      <Field label={t("chat.toolPart.openchamber.field.element")}>{[tag, label].filter(Boolean).join(" · ") || selector}</Field>
      <Field label={t("chat.toolPart.openchamber.field.selector")}>
        <Text class="break-all font-mono text-[12px] leading-[17px]">{selector}</Text>
      </Field>
      {entries.length > 0 ? (
        <Section label={t("chat.toolPart.openchamber.browser.styles")}>
          <View class="min-w-0 flex-col gap-0.5">
            {entries.map(([property, value]) => (
              <ListRow primary={property} secondary={value} />
            ))}
          </View>
        </Section>
      ) : null}
      <Actions />
    </>
  );
}
