import type { phoneKeysRuntime } from "@/lib/account/phoneKeys";

type PublicAccountKeys = ReturnType<ReturnType<typeof phoneKeysRuntime>["status"]>[number];
type FixtureAccount = Omit<PublicAccountKeys, "safetyCode" | "safetyRoot">;
type Request = PublicAccountKeys["pendingEnrolments"][number];

export const phoneDeviceRequestsLocale = "uk";
export const phoneDeviceRequestsCode = "ABCD-EFGH-JKLM";
export const phoneDeviceRequestsChoices = ["123456", "456789", "789123"];

const request = (id: string, deviceName: string | null, match: Request["match"] = null): Request => ({
  id, deviceId: `device-${id}`, deviceName, kind: "desktop", createdAt: 0, match,
});

const account = (
  accountId: string, pendingEnrolments: Request[], keys: PublicAccountKeys["keys"] = "ready",
): FixtureAccount => ({
  accountId, pendingEnrolments, keys, devices: [], generation: 1, waitingRevocations: 0,
  syncs: false, draft: null, enrolment: null, enrolmentEnded: null, invitation: null,
  joined: null, error: null,
});

type PhoneDeviceRequestsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  keys?: FixtureAccount[] | null;
  shown: readonly string[];
  busy?: boolean;
  failed?: boolean;
};

export const phoneDeviceRequestsStates: readonly (readonly PhoneDeviceRequestsState[])[] = [
  [
    { id: "phone-device-requests-loading", width: 396, direction: "ltr", shown: [] },
    { id: "phone-device-requests-failed", width: 396, direction: "ltr", keys: null, failed: true, shown: [] },
    { id: "phone-device-requests-empty", width: 396, direction: "ltr", keys: [], shown: [] },
    { id: "phone-device-requests-ready-empty", width: 396, direction: "ltr", keys: [account("ready-empty", [])], shown: [] },
    {
      id: "phone-device-requests-not-ready", width: 396, direction: "ltr",
      keys: [account("not-ready", [request("hidden", "Hidden offline device")], "offline")], shown: [],
    },
    {
      id: "phone-device-requests-base", width: 396, direction: "ltr",
      keys: [account("base", [request("laptop", "ThinkPad")])], shown: ["laptop"],
    },
    {
      id: "phone-device-requests-narrow", width: 246, direction: "ltr",
      keys: [account("narrow", [request("long", "Ноутбук із майстерні на другому поверсі")])], shown: ["long"],
    },
  ],
  [
    {
      id: "phone-device-requests-multiple", width: 396, direction: "ltr",
      keys: [
        account("offline-before", [request("offline", "Skipped offline device")], "offline"),
        account("ready-before", []),
        account("selected", [request("unnamed", null), request("waiting", "MacBook", { state: "waiting" })]),
        account("ready-after", [request("later", "Skipped later device")]),
      ],
      shown: ["unnamed", "waiting"],
    },
    {
      id: "phone-device-requests-busy", width: 396, direction: "ltr",
      keys: [account("busy", [request("held", "Chromebook")])], busy: true, shown: ["held"],
    },
    {
      id: "phone-device-requests-rtl", width: 396, direction: "rtl",
      keys: [account("rtl", [request("choices", "Surface", { state: "choose", choices: phoneDeviceRequestsChoices })])],
      shown: ["choices"],
    },
  ],
  [
    {
      id: "phone-device-requests-elsewhere", width: 396, direction: "ltr",
      keys: [account("elsewhere", [request("remote", "iPad", { state: "elsewhere" })])], shown: ["remote"],
    },
    {
      id: "phone-device-requests-lost", width: 396, direction: "ltr",
      keys: [account("lost", [request("disconnected", "Mac mini", { state: "lost" })])], shown: ["disconnected"],
    },
  ],
];
