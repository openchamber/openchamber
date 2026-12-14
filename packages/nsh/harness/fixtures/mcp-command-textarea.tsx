import { host, platform, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { CommandTextarea } from "../../src/ui/mcp-command-textarea";
import { mcpCommandTextareaStates } from "../../src/ui/mcp-command-textarea.states";
import { probe } from "../probe";

function CommandTextareaFrame({ id, width, direction, props }: (typeof mcpCommandTextareaStates)[number]) {
  const value = signal(props.value);
  const open = signal(props.open ?? false);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <CommandTextarea
        testID={id}
        value={value()}
        onChange={(next) => {
          probe(`${id}:change:${JSON.stringify(next)}`)();
          if (!next.length) open.set(false);
          value.set(next);
        }}
        preview={(count) => props.previewTemplate?.replace("{count}", String(count))
          ?? t("settings.mcp.page.connection.previewArgs", { count })}
        onDetectUrl={props.detectUrl ? (url) => probe(`${id}:url:${url}`)() : undefined}
        previewOpen={open()}
        onPreviewOpenChange={(next) => {
          probe(`${id}:${next ? "open" : "close"}`)();
          open.set(next);
        }}
      />
    </View>
  );
}

export function CommandTextareaFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 antialiased text-foreground">
      {mcpCommandTextareaStates.map((state) => <CommandTextareaFrame {...state} />)}
    </View>
  );
}
