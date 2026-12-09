import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import { Button } from "../ui/button";

export function Composer(props: { model: string; busy: () => boolean; onSend: (text: string) => void }) {
  const draft = signal("");
  const send = () => {
    const text = draft().trim();
    if (!text || props.busy()) return;
    props.onSend(text);
    draft.set("");
  };
  return (
    <View class="absolute bottom-0 left-0 right-0 items-center pb-4">
      <View class="w-full max-w-[768px] px-6">
        <View class="rounded-xl border border-border bg-elevated">
          <Input
            testID="composer"
            value={draft()}
            onChange={({ value }) => draft.set(value)}
            onSubmit={send}
            multiline
            submitBehavior="submit"
            placeholder="Ask anything…"
            class="min-h-[52px] max-h-[192px] px-4 pt-3 text-[14px] leading-[22px] text-foreground"
          />
          <View class="h-10 flex-row items-center justify-between px-2">
            <Text class="px-2 text-[12.5px] text-muted-foreground">{props.model}</Text>
            <Button size="sm" label={props.busy() ? "Working" : "Send"} disabled={props.busy()} onPress={send} testID="send" />
          </View>
        </View>
      </View>
    </View>
  );
}
