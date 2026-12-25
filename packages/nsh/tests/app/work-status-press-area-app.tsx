import "../../src/host/install";

import { host, mount, Text, View } from "nsh";

import { WorkStatusCollapsibleSection, WorkStatusRow } from "../../src/ui/work-status-primitives";

if (host.params.coarse) {
  const read = window.matchMedia;
  window.matchMedia = (query) => ({ ...read(query), matches: query === "(pointer: coarse)" || read(query).matches });
}

mount(() => (
  <View class="w-[300px] flex-col">
    <WorkStatusCollapsibleSection testID="section" id="press-area" title="Turn stats" defaultExpanded pressCoversBody>
      <View testID="first" class="h-[26px]"><Text>Elapsed</Text></View>
    </WorkStatusCollapsibleSection>
    <WorkStatusRow testID="last" label="3 files changed" onClick={() => undefined} />
    <View testID="below" class="h-10" />
  </View>
));
