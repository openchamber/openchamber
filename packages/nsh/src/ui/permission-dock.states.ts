import type { PermissionRequest } from "@/types/permission";

export type PermissionDockState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId: string;
  directory: string;
  hidden: boolean;
  permissions: PermissionRequest[];
};

const request = (id: string, sessionID: string, action: string, resources: string[], metadata: PermissionRequest["metadata"] = {}): PermissionRequest => ({
  id,
  sessionID,
  action,
  resources,
  save: resources,
  metadata,
});

const frame = (name: string) => ({ sessionId: `ses_${name}`, directory: `/fixture/permission-dock/${name}` });

const shellRequest = (name: string) => request(`per_${name}_shell`, `ses_${name}`, "shell", ["git push origin main"], { command: "git push origin main", description: "Push the release branch" });

export const permissionDockStates: readonly PermissionDockState[] = [
  { id: "permission-dock-single", width: 560, direction: "ltr", ...frame("single"), hidden: false, permissions: [shellRequest("single")] },
  {
    id: "permission-dock-several",
    width: 560,
    direction: "ltr",
    ...frame("several"),
    hidden: false,
    permissions: [
      shellRequest("several"),
      request("per_several_edit", "ses_several", "edit", ["src/index.ts"], { filepath: "src/index.ts" }),
      request("per_several_web", "ses_several", "webfetch", ["https://example.com/docs"], { url: "https://example.com/docs" }),
    ],
  },
  { id: "permission-dock-hidden", width: 560, direction: "ltr", ...frame("hidden"), hidden: true, permissions: [shellRequest("hidden")] },
  { id: "permission-dock-narrow", width: 320, direction: "ltr", ...frame("narrow"), hidden: false, permissions: [shellRequest("narrow")] },
  { id: "permission-dock-rtl", width: 560, direction: "rtl", ...frame("rtl"), hidden: false, permissions: [shellRequest("rtl")] },
];
