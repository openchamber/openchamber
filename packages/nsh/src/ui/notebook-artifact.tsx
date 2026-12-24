import { computed, Image, Text, View, WebView } from "nsh";
import { z } from "zod";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { ContentState } from "./content-state";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { ScrollableOverlay } from "./scrollable-overlay";

const text = z.union([z.string(), z.array(z.string())]).transform((value) => (Array.isArray(value) ? value.join("") : value));
const output = z.object({
  output_type: z.string(),
  text: text.optional(),
  data: z.record(z.string(), text.catch("")).optional(),
  ename: z.string().optional(),
  evalue: z.string().optional(),
  traceback: z.array(z.string()).optional(),
});
const notebook = z.object({
  cells: z.array(z.object({
    cell_type: z.string(),
    source: text,
    outputs: z.array(output).optional(),
    execution_count: z.number().nullable().optional(),
  })),
  metadata: z.object({ language_info: z.object({ name: z.string().optional() }).optional() }).optional(),
});

type Output = z.infer<typeof output>;

export type NotebookArtifactProps = {
  content: string;
  sizeBytes: number | null;
  htmlOutputDocument?: (html: string) => string;
  testID?: string;
};

const PRE_CLASS = "font-mono text-[12.5px] leading-[18px] whitespace-pre-wrap";

function OutputText(props: { text: string; class: string; testID?: string }) {
  const shown = () => stripAnsi(props.text).replace(/\n$/, "");
  return <View testID={props.testID}>{shown() ? <Text class={`${PRE_CLASS} ${props.class}`}>{shown()}</Text> : null}</View>;
}

const stripAnsi = (value: string): string => value.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g"), "");

function OutputBlock(props: { value: Output; htmlOutputDocument?: (html: string) => string; testID?: string }) {
  const value = props.value;
  if (value.output_type === "error") {
    return (
      <OutputText testID={props.testID} class="text-status-error" text={(value.traceback ?? [`${value.ename}: ${value.evalue}`]).join("\n")} />
    );
  }
  if (value.text !== undefined) return <OutputText testID={props.testID} class="text-foreground" text={value.text} />;
  const data = value.data ?? {};
  const image = data["image/png"] || data["image/jpeg"];
  if (image) {
    return (
      <Image
        testID={props.testID}
        class="max-w-full bg-white"
        src={`data:${data["image/png"] ? "image/png" : "image/jpeg"};base64,${image.replace(/\s/g, "")}`}
        accessibilityElementsHidden
      />
    );
  }
  const html = data["text/html"];
  if (html) {
    return <WebView testID={props.testID} html={props.htmlOutputDocument ? props.htmlOutputDocument(html) : html} allowNavigation={[]} class="h-64 w-full rounded bg-white" />;
  }
  return <OutputText testID={props.testID} class="text-foreground" text={data["text/plain"] ?? ""} />;
}

export function NotebookArtifact(props: NotebookArtifactProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const parsed = computed(() => {
    try {
      return notebook.parse(JSON.parse(props.content));
    } catch {
      return null;
    }
  });

  return (
    <If
      when={parsed()}
      else={<ContentState testID={props.testID} title={t("filesView.artifact.notebook.unreadable")} />}
    >
      {(read) => {
        const language = () => read().metadata?.language_info?.name ?? "python";
        return (
          <View testID={props.testID} class="flex h-full min-h-0 flex-col">
            <ArtifactMetaBar
              testID={id("meta")}
              items={[t("filesView.artifact.notebook.cells", { count: read().cells.length }), formatArtifactSize(props.sizeBytes)]}
            />
            <ScrollableOverlay outerClass="min-h-0 flex-1">
              <View class="flex min-w-0 flex-col gap-3 p-3">
                <Each of={read().cells} key="index">
                  {(cell, index) => (
                    <View testID={id(`cell-${index()}`)} class="flex min-w-0 flex-col gap-2">
                      <If
                        when={cell().cell_type === "markdown"}
                        else={(
                          <View class="py-2.5">
                            <SimpleMarkdownRenderer
                              content={`\`\`\`${cell().cell_type === "code" ? language() : "text"}\n${cell().source}\n\`\`\``}
                              enableFileReferences={false}
                            />
                          </View>
                        )}
                      >
                        <SimpleMarkdownRenderer content={cell().source} className="typography-markdown-body" enableFileReferences={false} />
                      </If>
                      <Each of={cell().outputs ?? []} key="index">
                        {(value, outputIndex) => (
                          <OutputBlock
                            testID={id(`cell-${index()}-output-${outputIndex()}`)}
                            value={value()}
                            htmlOutputDocument={props.htmlOutputDocument}
                          />
                        )}
                      </Each>
                    </View>
                  )}
                </Each>
              </View>
            </ScrollableOverlay>
          </View>
        );
      }}
    </If>
  );
}
