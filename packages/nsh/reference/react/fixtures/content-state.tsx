import { Icon } from "@/components/icon/Icon";
import { Button } from "@/components/ui/button";
import { ContentState } from "@/components/ui/content-state";

import { contentStateBare, contentStateFull } from "../../../src/ui/content-state.states";

export function ContentStateFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16, width: 420 }}>
      <div data-testid="full" style={{ height: 260, display: "flex" }}>
        <ContentState
          icon={<Icon name="chat-4" className="size-6 text-muted-foreground" />}
          title={<div data-testid="full-title">{contentStateFull.title}</div>}
          description={<div data-testid="full-description">{contentStateFull.description}</div>}
          actions={
            <>
              <Button data-testid="full-action" size="sm">{contentStateFull.action}</Button>
              <Button data-testid="full-secondary" size="sm" variant="outline">{contentStateFull.secondary}</Button>
            </>
          }
        />
      </div>
      <div data-testid="bare" style={{ height: 120, display: "flex" }}>
        <ContentState title={<div data-testid="bare-title">{contentStateBare.title}</div>} />
      </div>
    </div>
  );
}
