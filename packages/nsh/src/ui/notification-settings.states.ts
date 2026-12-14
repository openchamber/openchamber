export type NotificationSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const NOTIFICATION_SETTINGS_UI_STATE = {
  nativeNotificationsEnabled: true,
  notificationMode: "hidden-only",
  notifyOnSubtasks: true,
  notifyOnCompletion: true,
  notifyOnWorkDone: true,
  notifyOnWaitingOnYou: false,
  notifyOnPullRequests: true,
  notifyOnError: true,
  notifyOnQuestion: false,
  notificationTemplates: {
    completion: { title: "{project_name} finished", message: "" },
    error: { title: "", message: "" },
    question: { title: "", message: "" },
    subtask: { title: "", message: "" },
    workDone: { title: "", message: "" },
    waitingOnYou: { title: "", message: "{last_message}" },
  },
} as const;

export const notificationSettingsStates: readonly NotificationSettingsState[] = [
  { id: "notification-settings-base", width: 720, direction: "ltr" },
  { id: "notification-settings-narrow", width: 360, direction: "ltr" },
  { id: "notification-settings-rtl", width: 720, direction: "rtl" },
];
