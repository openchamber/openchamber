import { getChatsRoot, isChatDirectoryPath } from "@/lib/chatDirectories"
import type { Session } from "@/lib/opencode/model"
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch"
import { isBtwSession } from "@/lib/sessionBtwMetadata"
import { subscribeToSettingsSynced } from "@/lib/settingsSynced"
import { isSessionlessWorkflowAgent } from "@/lib/sessionWorkflowMetadata"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore"

const hasTopLevelChat = (sessions: readonly Session[]): boolean => sessions.some((session) => (
  isChatDirectoryPath(session.directory)
  && !session.parentID
  && !session.time?.archived
  && !isBtwSession(session)
  && !isSessionlessWorkflowAgent(session)
))

const sectionFollowsChats = (): boolean => useSessionDisplayStore.getState().chatsSectionFollowsChats === getRuntimeKey()

let settingOwnVisibility = false
let serverSettingsPending = false

const setChatsSectionShown = (shown: boolean): void => {
  settingOwnVisibility = true
  try {
    useSessionDisplayStore.setState({ showChatsSection: shown })
  } finally {
    settingOwnVisibility = false
  }
  void import("@/lib/persistence")
    .then(({ updateDesktopSettings }) => updateDesktopSettings({ sidebarShowChatsSection: shown }))
    .catch((error) => {
      console.warn("Failed to save the Chats section visibility:", error)
    })
}

let stopFollowing: (() => void) | null = null

const followChats = (): void => {
  if (stopFollowing || !sectionFollowsChats()) return
  const stopSessions = useGlobalSessionsStore.subscribe((state, previous) => {
    if (state.activeSessions === previous.activeSessions || !sectionFollowsChats()) return
    if (!state.hasLoaded || !previous.hasLoaded || getChatsRoot() === null) return
    const hasChat = hasTopLevelChat(state.activeSessions)
    if (hasChat === hasTopLevelChat(previous.activeSessions)) return
    if (useSessionDisplayStore.getState().showChatsSection !== hasChat) setChatsSectionShown(hasChat)
  })
  const stopDisplay = useSessionDisplayStore.subscribe((state, previous) => {
    if (!settingOwnVisibility && !serverSettingsPending && state.showChatsSection !== previous.showChatsSection && sectionFollowsChats()) {
      useSessionDisplayStore.setState({ chatsSectionFollowsChats: null })
      return
    }
    if (state.chatsSectionFollowsChats === null) stopFollowing?.()
  })
  stopFollowing = () => {
    stopSessions()
    stopDisplay()
    stopFollowing = null
  }
}
queueMicrotask(() => {
  followChats()
  subscribeRuntimeEndpointChanged(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey !== previousRuntimeKey) serverSettingsPending = true
    followChats()
  })
  subscribeToSettingsSynced(() => {
    serverSettingsPending = false
  })
})

export function showChatsSectionForNewChat(): void {
  if (useSessionDisplayStore.getState().showChatsSection) return
  useSessionDisplayStore.setState({ chatsSectionFollowsChats: getRuntimeKey() })
  setChatsSectionShown(true)
  followChats()
}
