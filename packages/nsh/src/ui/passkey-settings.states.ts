import type { StoredPasskey } from "@/lib/passkeys";

export type PasskeySettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  status: "loading" | "disabled" | "enabled" | "insecure";
  list?: "loading" | "error";
  pending?: "register" | "reset" | "revoke" | "rename" | "edit";
  passkeys?: StoredPasskey[];
};

function saved(id: string, label: string, customLabel: string | null = null, lastUsedAt: number | null = null): StoredPasskey {
  return { id, label, customLabel, createdAt: 0, lastUsedAt, deviceType: "singleDevice", backedUp: false };
}

export const loadError = "Сервер тимчасово не може завантажити збережені ключі доступу.";
export const statusError = "Не вдалося перевірити стан ключів доступу.";
export const resetError = "Не вдалося завершити всі сеанси.";
export const renamedLabel = "Desk key";

export const passkeySettingsColumns: readonly (readonly PasskeySettingsState[])[] = [
  [
    { id: "passkey-settings-base", width: 308, direction: "ltr", status: "enabled", passkeys: [
      saved("desktop", "Security key"),
      saved("phone", "Personal phone", "Personal phone", new Date(2026, 2, 14, 15, 4).getTime()),
    ] },
    { id: "passkey-settings-empty", width: 308, direction: "ltr", status: "enabled" },
    { id: "passkey-settings-password", width: 308, direction: "ltr", status: "disabled" },
    { id: "passkey-settings-editing", width: 308, direction: "ltr", status: "enabled", pending: "edit", passkeys: [
      saved("editing", "Work laptop", "Work laptop"),
    ] },
  ],
  [
    { id: "passkey-settings-registering", width: 340, direction: "ltr", status: "enabled", pending: "register" },
    { id: "passkey-settings-resetting", width: 340, direction: "ltr", status: "enabled", pending: "reset" },
    { id: "passkey-settings-loading", width: 340, direction: "ltr", status: "enabled", list: "loading" },
    { id: "passkey-settings-error", width: 340, direction: "ltr", status: "enabled", list: "error" },
    { id: "passkey-settings-loading-password", width: 340, direction: "ltr", status: "loading" },
  ],
  [
    { id: "passkey-settings-narrow", width: 250, direction: "ltr", status: "enabled", passkeys: [
      saved("long", "Резервний ключ доступу для особистого ноутбука та домашнього комп’ютера"),
    ] },
    { id: "passkey-settings-rtl", width: 296, direction: "rtl", status: "enabled", passkeys: [
      saved("rtl", "مفتاح الأمان للجهاز الشخصي"),
    ] },
    { id: "passkey-settings-revoking", width: 296, direction: "ltr", status: "enabled", pending: "revoke", passkeys: [
      saved("removal", "Old laptop"),
      saved("spare", "Spare key"),
    ] },
    { id: "passkey-settings-insecure", width: 296, direction: "ltr", status: "insecure" },
  ],
  [
    { id: "passkey-settings-renaming", width: 260, direction: "ltr", status: "enabled", pending: "rename", passkeys: [
      saved("renaming", "Laptop key", " Laptop key "),
      saved("other", "Other key"),
    ] },
  ],
];

export const passkeySettingsStates = passkeySettingsColumns.flat();
