import { computed, effect, Scroll, signal, untracked, View } from "nsh";
import type { ScrollRef } from "nsh";
import { Scrollbar } from "nsh/base";
import type { PartShell } from "openchamber-native";

import type { FilePart } from "@/lib/opencode/model";

import { alwaysShowScrollbars } from "../ui/overlay-scrollbar/overlay-scrollbar";
import { LinkCard, type OpenPromptLink } from "./LinkCard";
import type { OpenPromptFile } from "./prompt-file-preview";
import { UserFile } from "./UserFile";

export function PromptFiles(props: { messageId: string; files: readonly PartShell[]; onOpen?: OpenPromptFile; links?: readonly FilePart[]; onOpenLink?: OpenPromptLink; alone: boolean; testID?: string; ref?: (ref: ScrollRef) => void }) {
  const scroller = signal<ScrollRef | undefined>(undefined);
  const messageId = computed(() => props.messageId);
  effect(() => {
    if (messageId()) untracked(scroller)?.scrollTo({ x: 0, animated: false });
  });
  return (
    <View testID={props.testID} class={`relative -mx-1 overflow-hidden ${props.alone ? "" : "mb-2"}`}>
      <Scroll horizontal scrollbar={false} ref={(ref) => {
        scroller.set(ref);
        props.ref?.(ref);
      }} contentClass="flex-row gap-1.5 px-1 py-0.5">
        <Each of={props.links ?? []} key={(link) => link.id}>
          {(link) => <LinkCard link={link()} onOpen={props.onOpenLink} />}
        </Each>
        <Each of={props.files} key={(file) => file.id}>
          {(file) => <UserFile file={file} onOpen={() => props.onOpen?.(file(), props.files)} />}
        </Each>
      </Scroll>
      <Scrollbar
        scroll={scroller()}
        axis="horizontal"
        mode={alwaysShowScrollbars() ? "always" : "scrolling"}
        motion={{ idle: 1000, enter: 200, exit: 200 }}
        minThumbLength={32}
        class="absolute inset-x-2 bottom-0 h-2.5 py-[3px] hover:py-[2px]"
        thumbClass="h-full rounded-full bg-oc-scrollbar-thumb opacity-80 transition-colors hover:bg-oc-scrollbar-thumb-hover hover:opacity-100 active:bg-oc-scrollbar-thumb-hover active:opacity-100"
      />
    </View>
  );
}
