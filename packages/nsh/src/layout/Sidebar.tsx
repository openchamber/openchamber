import { List, Text, View } from "nsh";

import { Button } from "../ui/button";
import type { SessionEntry, SessionListStore } from "../stores/sessions";

const ago = (updated: number, now: number) => {
  const minutes = Math.max(1, Math.round((now - updated) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`;
};

export function Sidebar(props: { store: SessionListStore; project: string; now: number }) {
  const store = props.store;
  return (
    <View class="w-[280px] bg-sidebar border-r border-border">
      <View class="h-12 flex-row items-center justify-between px-3">
        <Text class="text-[13px] font-semibold text-foreground">{props.project}</Text>
        <Button variant="ghost" size="sm" label="New" />
      </View>
      <List
        each={store.sessions()}
        keyExtractor={(entry: SessionEntry) => entry.id}
        estimatedItemSize={32}
        class="flex-1 bg-sidebar"
        contentStyle={{ paddingLeft: 8, paddingRight: 8, paddingBottom: 12 }}
      >
        {(entry: () => SessionEntry) => (
          <View
            testID={`session-${entry().id}`}
            role="button"
            onPress={() => store.select(entry().id)}
            class={`h-8 flex-row items-center gap-2 rounded-lg px-2 hover:bg-interactive-hover ${store.current() === entry().id ? "bg-interactive-active" : ""}`}
          >
            <Text class="flex-1 text-[13px] leading-[18px] text-foreground whitespace-nowrap">{entry().title}</Text>
            <Text class="text-[11.5px] text-sidebar-foreground">{entry().busy ? "●" : ago(entry().updated, props.now)}</Text>
          </View>
        )}
      </List>
    </View>
  );
}
