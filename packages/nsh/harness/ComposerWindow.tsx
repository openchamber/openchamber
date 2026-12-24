import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";

import { Composer } from "../src/ui/composer/Composer";
import type { ComposerMessage } from "../src/ui/composer/Composer";
import { fixtureCommands, fixtureFiles } from "../src/ui/composer/composer.states";

function Sent(props: { message: ComposerMessage }) {
  const files = props.message.attachments.map((a) => `${a.filename} (${a.mimeType}, ${a.size} B)`).join(", ");
  return (
    <View class="gap-1 rounded-[10px] bg-muted px-3 py-2">
      <Text class="text-[14px] leading-[21px] text-foreground select-text">{props.message.text}</Text>
      {files ? <Text class="text-[12px] leading-[17px] text-surface-muted-foreground">{files}</Text> : null}
    </View>
  );
}

function ComposerCheck() {
  const sent = signal<ComposerMessage[]>([]);
  const composing = signal<string | null>(null);
  return (
    <View class="flex-1 bg-background text-[16px] leading-[1.5]">
      <View selectable class="flex-1 min-h-0 gap-3 overflow-hidden px-10 pt-8">
        <Text class="text-[13px] leading-[20px] text-surface-muted-foreground">
          {composing() === null ? "Not composing" : `Composing: ${composing()}`}
        </Text>
        <Each of={sent()} key="index">
          {(message) => <Sent message={message()} />}
        </Each>
      </View>
      <View class="w-full px-10 pb-4">
        <Composer
          files={fixtureFiles}
          commands={fixtureCommands}
          autoFocus
          onSend={(message) => sent.update((all) => [...all, message])}
          onCompositionChange={(text) => composing.set(text)}
        />
      </View>
    </View>
  );
}

mount(() => (
  <Window id="main" title="Composer check" defaultSize={{ width: 900, height: 640 }}>
    <ComposerCheck />
  </Window>
));
