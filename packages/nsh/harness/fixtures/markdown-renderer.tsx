import { ErrorBoundary, Text, View, host, platform, signal } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MarkdownContent, MarkdownRenderer, SimpleMarkdownRenderer } from "../../src/ui/markdown-renderer";
import type { MarkdownContentProps } from "../../src/ui/markdown-renderer";
import { markdownRendererPendingStates, markdownRendererStates } from "../../src/ui/markdown-renderer.states";
import { probe } from "../probe";

const pending = () => new Promise<never>(() => undefined);

function MarkdownRendererLifecycle(props: { fail: boolean; controls: boolean }) {
  const shown = signal(false);
  const content = signal("First preview.");
  let finishLoad: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    finishLoad = resolve;
  });
  host.on("markdown-renderer:load", () => finishLoad());
  host.on("markdown-renderer:show", () => shown.set(true));
  host.on("markdown-renderer:edit", () => content.set("Second preview."));

  const load = async () => {
    probe("load")();
    await ready;
    if (props.fail) throw new Error("Renderer load failed");
    const module = await import("../../src/ui/markdown-renderer-impl");
    return {
      ...module,
      MarkdownContent(props: MarkdownContentProps) {
        probe("mount")();
        return <module.MarkdownContent {...props} />;
      },
    };
  };

  return (
    <View testID="fixture" class="w-80">
      {props.controls ? (
        <View class="flex-row gap-1">
          <Button testID="markdown-show" label="Show" onPress={() => shown.set(true)} />
          <Button testID="markdown-resolve" label="Finish loading" disabled={!shown()} onPress={finishLoad} />
          <Button testID="markdown-edit" label="Edit" disabled={!shown()} onPress={() => content.set("Second preview.")} />
        </View>
      ) : null}
      <ErrorBoundary fallback={<Text testID="markdown-renderer-load-error">{t("errorBoundary.title")}</Text>}>
        {() => shown() ? <MarkdownContent content={content()} loadMarkdownRendererModule={load} enableFileReferences={false} /> : null}
      </ErrorBoundary>
    </View>
  );
}

export function MarkdownRendererFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.lifecycle) return <MarkdownRendererLifecycle fail={host.params.lifecycle === "error"} controls={false} />;
  if (host.params.state === "cold-load" || host.params.state === "cold-error") {
    return <MarkdownRendererLifecycle fail={host.params.state === "cold-error"} controls />;
  }

  return (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground antialiased">
      {markdownRendererPendingStates.map((state) => (
        <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
          {state.kind === "renderer" ? (
            <MarkdownRenderer {...state.props} isMobileSurfaceRuntime={state.mobile ?? false} loadMarkdownRendererModule={pending} />
          ) : state.kind === "content" ? (
            <MarkdownContent {...state.props} loadMarkdownRendererModule={pending} />
          ) : (
            <SimpleMarkdownRenderer
              {...state.props}
              isMobileSurfaceRuntime={state.mobile ?? false}
              fallbackContent={state.fallback === undefined ? undefined : <Text class="text-[16px] leading-6">{state.fallback}</Text>}
              loadMarkdownRendererModule={pending}
            />
          )}
        </View>
      ))}
      {markdownRendererStates.map((state) => (
        <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
          {state.kind === "renderer" ? (
            <MarkdownRenderer {...state.props} enableFileReferences={false} />
          ) : state.kind === "content" ? (
            <MarkdownContent {...state.props} enableFileReferences={false} />
          ) : (
            <SimpleMarkdownRenderer {...state.props} enableFileReferences={false} />
          )}
        </View>
      ))}
    </View>
  );
}
