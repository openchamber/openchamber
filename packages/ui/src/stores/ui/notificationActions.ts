import type { UIStoreSlice } from './types';

export const createNotificationActions: UIStoreSlice<
  | 'setNativeNotificationsEnabled'
  | 'setNotificationSoundEnabled'
  | 'setNotificationInboxEnabled'
  | 'setNotificationMode'
  | 'setSuppressMobilePushWhileDesktopActive'
  | 'setNotifyOnSubtasks'
  | 'setDockBadgeEnabled'
  | 'setNotifyOnCompletion'
  | 'setNotifyOnWorkDone'
  | 'setNotifyOnWaitingOnYou'
  | 'setNotifyOnPullRequests'
  | 'setNotifyOnError'
  | 'setNotifyOnSubagentErrors'
  | 'setNotifyOnQuestion'
  | 'setNotificationInboxFilter'
  | 'setNotificationTemplates'
  | 'setSummarizeLastMessage'
  | 'setSummaryThreshold'
  | 'setSummaryLength'
  | 'setMaxLastMessageLength'
> = (set) => ({
  setNativeNotificationsEnabled: (value) => {
    set({ nativeNotificationsEnabled: value });
  },

  setNotificationSoundEnabled: (value) => {
    set({ notificationSoundEnabled: value });
  },

  setNotificationInboxEnabled: (value) => {
    set({ notificationInboxEnabled: value });
  },

  setNotificationMode: (mode) => {
    set({ notificationMode: mode });
  },

  setSuppressMobilePushWhileDesktopActive: (value) => { set({ suppressMobilePushWhileDesktopActive: value }); },

  setNotifyOnSubtasks: (value) => {
    set({ notifyOnSubtasks: value });
  },

  setDockBadgeEnabled: (value) => {
    set({ dockBadgeEnabled: value });
  },

  setNotifyOnCompletion: (value) => { set({ notifyOnCompletion: value }); },

  setNotifyOnWorkDone: (value) => { set({ notifyOnWorkDone: value }); },

  setNotifyOnWaitingOnYou: (value) => { set({ notifyOnWaitingOnYou: value }); },

  setNotifyOnPullRequests: (value) => { set({ notifyOnPullRequests: value }); },

  setNotifyOnError: (value) => { set({ notifyOnError: value }); },

  setNotifyOnSubagentErrors: (value) => { set({ notifyOnSubagentErrors: value }); },

  setNotifyOnQuestion: (value) => { set({ notifyOnQuestion: value }); },

  setNotificationInboxFilter: (value) => {
    set((state) => ({
      notificationInboxFilter: { ...state.notificationInboxFilter, ...value },
    }));
  },

  setNotificationTemplates: (templates) => {
    set((state) => ({
      notificationTemplates: typeof templates === 'function'
        ? templates(state.notificationTemplates)
        : templates,
    }));
  },

  setSummarizeLastMessage: (value) => { set({ summarizeLastMessage: value }); },

  setSummaryThreshold: (value) => { set({ summaryThreshold: value }); },

  setSummaryLength: (value) => { set({ summaryLength: value }); },

  setMaxLastMessageLength: (value) => { set({ maxLastMessageLength: value }); },
});
