import { getPermissionToolPresentation } from "@/components/chat/permissionToolPresentation";

import { permissionToolPresentationStates } from "../../../src/ui/permission-tool-presentation.states";
import { Tag } from "./tag";

export function PermissionToolPresentationFixture() {
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      {permissionToolPresentationStates.map(({ id, width, direction, permission }) => {
        const tool = getPermissionToolPresentation(permission);
        return (
          <div key={id} data-testid={id} dir={direction} style={{ width }} className="flex items-center gap-1.5 text-muted-foreground">
            <Tag id={`${id}-icon`}>{tool.icon}</Tag>
            <span data-testid={`${id}-name`} dir="auto" className="min-w-0 typography-meta font-medium">{tool.name}</span>
          </div>
        );
      })}
    </div>
  );
}
