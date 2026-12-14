import type { PermissionRequest } from "@/lib/opencode/model";

const states: readonly { kind: string; action: string; width?: number; direction?: "ltr" | "rtl" }[] = [
  { kind: "edit", action: "STR_REPLACE_BASED_EDIT_TOOL" },
  { kind: "write", action: "File_Write" },
  { kind: "shell", action: "Bash" },
  { kind: "webfetch", action: "Curl" },
  { kind: "linear", action: "Linear_Create_Issue" },
  { kind: "linear-exact", action: "LINEAR" },
  { kind: "linear-unrelated", action: "Linearity" },
  { kind: "cloudflare", action: "Cloudflare_List_Accounts" },
  { kind: "cloudflare-exact", action: "CLOUDFLARE" },
  { kind: "cloudflare-alias", action: "Claudflare_List_Accounts" },
  { kind: "cloudflare-alias-exact", action: "CLAUDFLARE" },
  { kind: "custom", action: "ReadNotebook" },
  { kind: "empty", action: "" },
  { kind: "narrow", action: "terminal", width: 80 },
  { kind: "rtl", action: "مراجعة مستندات المشروع والملاحظات المرفقة قبل النشر", width: 480, direction: "rtl" },
];

export const permissionToolPresentationStates = states.map(({ kind, action, width = 320, direction = "ltr" }) => {
  const id = `permission-tool-presentation-${kind}`;
  const permission: PermissionRequest = { id, sessionID: "fixture-session", action, resources: [] };
  return { id, width, direction, permission };
});
