import { effect, Scroll, signal, View } from "nsh";

import type { ReceivedPageItem } from "@/lib/received-pages/api";

import { t } from "../lib/i18n";
import { MobileConnectionWelcome } from "./mobile-connection-welcome";
import { MobileFullscreenSurface } from "./mobile-fullscreen-surface";
import { ReceivedPagePanel } from "./received-page-panel";
import type { ReceivedPagePanelProps } from "./received-page-panel";
import { ReceivedPageRow } from "./received-pages-list";

type WelcomeProps = Parameters<typeof MobileConnectionWelcome>[0];

export type MobileDisconnectedHomeProps = {
  onConnected: () => void;
  notice?: WelcomeProps["notice"];
  pages?: readonly ReceivedPageItem[] | null;
  registerOfflinePagesLink?: (open: () => void) => (() => void) | undefined;
  welcomeProps?: Partial<WelcomeProps>;
  pageProps?: (id: string) => Partial<ReceivedPagePanelProps>;
  initialOpenPage?: OfflineDetail | null;
  testID?: string;
};

type OfflineDetail = { receivedId: string; title: string };

function OfflinePages(props: Pick<MobileDisconnectedHomeProps, "pages" | "pageProps" | "testID" | "initialOpenPage"> & { onClose: () => void }) {
  const detail = signal<OfflineDetail | null>(props.initialOpenPage ?? null);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const caption = () => t("contextPanel.mode.pages");
  return () => {
    const pages = props.pages;
    if (!pages?.length) return null;
    const opened = detail();
    return (
      <>
        <MobileFullscreenSurface open testID={id("pages")} onClose={props.onClose} ariaLabel={caption()} title={caption()}>
          <Scroll class="min-h-0 flex-1">
            <View role="list" accessibilityLabel={caption()} testID={id("list")} class="gap-0.5 p-2">
              <Each of={pages} key={(page: ReceivedPageItem) => page.receivedId}>
                {(page: () => ReceivedPageItem) => (
                  <ReceivedPageRow
                    testID={id(`row-${page().receivedId}`)}
                    page={page()}
                    onOpen={(item: ReceivedPageItem, title: string) => detail.set({ receivedId: item.receivedId, title })}
                  />
                )}
              </Each>
            </View>
          </Scroll>
        </MobileFullscreenSurface>
        {opened ? (
          <MobileFullscreenSurface open testID={id("detail")} onClose={() => detail.set(null)} ariaLabel={opened.title} title={opened.title}>
            <ReceivedPagePanel {...props.pageProps?.(opened.receivedId)} testID={id("document")} receivedId={opened.receivedId} canAddToChat={false} />
          </MobileFullscreenSurface>
        ) : null}
      </>
    );
  };
}

export function MobileDisconnectedHome(props: MobileDisconnectedHomeProps) {
  const pagesOpen = signal(false);
  effect(() => props.registerOfflinePagesLink?.(() => pagesOpen.set(true)));
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-1">
      <MobileConnectionWelcome {...props.welcomeProps} onConnected={props.onConnected} notice={props.notice} />
      {() => pagesOpen() ? <OfflinePages pages={props.pages} pageProps={props.pageProps} initialOpenPage={props.initialOpenPage} testID={props.testID} onClose={() => pagesOpen.set(false)} /> : null}
    </View>
  );
}
