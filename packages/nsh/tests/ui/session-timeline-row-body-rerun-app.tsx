import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { probe } from "../../harness/probe";
import { SessionTimelineRowBody } from "../../src/ui/session-timeline-row-body";

// A slot that never changes: it is built again only when the body's tree is rebuilt.
function MountProbe() {
  probe("done-hint-mount")();
  return <Text testID="rerun-done-hint">done</Text>;
}

function SessionTimelineRowBodyRerunApp() {
  const step = signal(0);
  const hovered = signal(false);
  const compact = signal(true);
  const advance = () => step.set(step() + 1);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: 320 }}>
      <SessionTimelineRowBody
        testID="rerun-body"
        compact={compact()}
        project={null}
        projectLabel={null}
        title={step() > 1 ? "Renamed session" : "Session"}
        titleClassName={step() > 2 ? "font-semibold text-foreground" : "text-oc-title-rest"}
        branchLabel={step() > 0 ? "feature/rows" : null}
        statusDot={step() > 3 ? <Text testID="rerun-status">busy</Text> : null}
        pinnedMarker={step() > 4 ? <Text testID="rerun-pinned">pinned</Text> : null}
        timeSlot={step() > 5 ? "2m" : null}
        directoryIndicator={null}
        prBadge={null}
        zombieIndicator={null}
        badges={null}
        doneHint={<MountProbe />}
        hideMetaOnHoverClass=""
        actionsReserveClass="[--oc-actions-reserve:3rem]"
        actionsMaskClass="group-hover:oc-actions-mask"
        actionsHovered={hovered()}
      />
      <View testID="rerun-advance" accessibilityLabel="Advance" class="h-6 w-6" onPress={advance} />
      <View testID="rerun-hover" accessibilityLabel="Hover" class="h-6 w-6" onPress={() => hovered.set(!hovered())} />
      <View testID="rerun-detailed" accessibilityLabel="Detailed" class="h-6 w-6" onPress={() => compact.set(!compact())} />
    </View>
  );
}

mount(SessionTimelineRowBodyRerunApp);
