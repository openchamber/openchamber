import { signal, View } from "nsh";

import type { SearchScope } from "@/lib/search/omniQuery";

import { SidebarHeader } from "../../src/ui/sidebar-header";
import type { SidebarSearchInputRef } from "../../src/ui/sidebar-header";
import {
  SIDEBAR_HEADER_ICON_CLASS,
  SIDEBAR_HEADER_NSH_BUTTON_CLASS,
  sidebarHeaderStates,
} from "../../src/ui/sidebar-header.states";
import type { SidebarHeaderState } from "../../src/ui/sidebar-header.states";
import { probe } from "../probe";

function StatefulHeader(props: { state: SidebarHeaderState }) {
  const { id, props: initial } = props.state;
  const query = signal(initial.sessionSearchQuery);
  const scope = signal<SearchScope>(initial.searchScope);
  const inputRef: SidebarSearchInputRef = { current: null };
  return (
    <SidebarHeader
      testID={id}
      hideDirectoryControls={initial.hideDirectoryControls}
      showProjectDisplayControls={initial.showProjectDisplayControls}
      showSectionControls={initial.showSectionControls}
      showPagesSection={initial.showPagesSection}
      headerActionIconClass={SIDEBAR_HEADER_ICON_CLASS}
      headerActionButtonClass={SIDEBAR_HEADER_NSH_BUTTON_CLASS}
      closeSessionSearch={probe(`${id}:closeSessionSearch`)}
      sessionSearchInputRef={inputRef}
      sessionSearchQuery={query()}
      setSessionSearchQuery={(value) => {
        probe(`${id}:setSessionSearchQuery`)();
        query.set(value);
      }}
      searchScope={scope()}
      setSearchScope={(next) => scope.set(next)}
      searchStatus={initial.searchStatus}
      searchMatchCount={initial.searchMatchCount}
      collapseAll={probe(`${id}:collapseAll`)}
      expandAll={probe(`${id}:expandAll`)}
      openSectionsManager={probe(`${id}:openSectionsManager`)}
      closeSectionsManager={probe(`${id}:closeSectionsManager`)}
      markAllSessionsViewed={probe(`${id}:markAllSessionsViewed`)}
      editSection={(section, isNew) => probe(`${id}:editSection:${section.kind}:${String(isNew)}`)()}
    />
  );
}

export function SidebarHeaderFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sidebarHeaderStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <StatefulHeader state={state} />
        </View>
      ))}
    </View>
  );
}
