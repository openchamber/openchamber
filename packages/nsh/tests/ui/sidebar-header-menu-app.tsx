import { cleanup, host, mount, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { SidebarHeader } from "../../src/ui/sidebar-header";
import type { SidebarHeaderProps } from "../../src/ui/sidebar-header";

// The sidebar header over a state object replaced whole, with its buttons shown in the top bar's
// slot and each prop read from that object, as the app has them. On "arrive" comes an unread session, and every action is another function.
const controls = signal<JSX.Element | null>(null);
const listControlsSlot = { show: (next: JSX.Element | null) => controls.set(next) };
const sessionSearchInputRef = { current: null };
let built = 0;

function Manager() {
  built += 1;
  return <Text testID="manager">{`manager ${built}`}</Text>;
}

const state = (late: boolean): SidebarHeaderProps => ({
  testID: "header", hideDirectoryControls: false, showProjectDisplayControls: true, showSectionControls: true, showPagesSection: false,
  headerActionIconClass: "size-4", headerActionButtonClass: "size-7 items-center justify-center", listControlsSlot,
  closeSessionSearch: () => {}, sessionSearchInputRef, sessionSearchQuery: "", setSessionSearchQuery: () => {},
  searchScope: "everything", setSearchScope: () => {}, searchStatus: { kind: "idle" }, searchMatchCount: null,
  collapseAll: () => {}, expandAll: () => {}, openSectionsManager: () => {}, closeSectionsManager: () => {},
  sectionsManagerOpen: late, hasUnreadSession: late, markAllSessionsViewed: () => {}, sectionsManager: () => <Manager />,
});

function App() {
  const current = signal(state(false));
  cleanup(host.on("arrive", () => { current.set(state(true)); }));
  const search = (searchScope: SidebarHeaderProps["searchScope"]) => current.set({
    ...state(false), sessionSearchQuery: "ve", searchScope, searchScopes: ["everything", "titles"], setSearchScope: search,
  });
  cleanup(host.on("search", () => search("everything")));
  return (
    <View class="flex-1 gap-4 p-4">
      <View class="h-8 flex-row">{controls()}</View>
      <View class="w-[300px]">
        <SidebarHeader
          testID={current().testID}
          hideDirectoryControls={current().hideDirectoryControls}
          showProjectDisplayControls={current().showProjectDisplayControls}
          showSectionControls={current().showSectionControls}
          showPagesSection={current().showPagesSection}
          headerActionIconClass={current().headerActionIconClass}
          headerActionButtonClass={current().headerActionButtonClass}
          listControlsSlot={current().listControlsSlot}
          closeSessionSearch={current().closeSessionSearch}
          sessionSearchInputRef={current().sessionSearchInputRef}
          sessionSearchQuery={current().sessionSearchQuery}
          setSessionSearchQuery={current().setSessionSearchQuery}
          searchScope={current().searchScope}
          setSearchScope={current().setSearchScope}
          searchStatus={current().searchStatus}
          searchScopes={current().searchScopes}
          searchMatchCount={current().searchMatchCount}
          collapseAll={current().collapseAll}
          expandAll={current().expandAll}
          openSectionsManager={current().openSectionsManager}
          closeSectionsManager={current().closeSectionsManager}
          sectionsManager={current().sectionsManager}
          sectionsManagerOpen={current().sectionsManagerOpen}
          hasUnreadSession={current().hasUnreadSession}
          markAllSessionsViewed={current().markAllSessionsViewed}
        />
      </View>
    </View>
  );
}

mount(App);
