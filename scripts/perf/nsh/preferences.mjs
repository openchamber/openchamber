import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { readLayout } from "./layout-reader.mjs"
import registry from "../../../packages/vscode/src/settings-registry.json" with { type: "json" }

const profileKey = key => registry.fields[key]?.scope === "profile"
const record = value => value !== null && typeof value === "object" && !Array.isArray(value)

export function desktopSettings(instance, profile) {
  const invalid = () => { throw new Error("Cannot read the desktop preferences") }
  if (!record(instance) || profile?.version !== 1 || !record(profile.fields)) invalid()
  const config = Object.fromEntries(Object.entries(instance).filter(([key]) => !profileKey(key)))
  for (const [key, entry] of Object.entries(profile.fields)) {
    if (!record(entry)) invalid()
    if (!("value" in entry || "surfaces" in entry)) continue
    if (!("value" in entry) && !record(entry.surfaces)) invalid()
    if (record(entry.surfaces)) {
      for (const [surface, field] of Object.entries(entry.surfaces)) {
        if (!["desktop", "web", "mobile", "vscode"].includes(surface) || !record(field) || !("value" in field)) invalid()
      }
    }
    if (!profileKey(key) || !appearance.includes(key)) continue
    const field = entry.surfaces?.desktop ?? entry
    if ("value" in field) config[key] = field.value
  }
  return config
}

// Persist only the sanitized effective values, never the source profile or its other surfaces.
export function seedSettings(settings) {
  const fields = {}
  for (const [key, value] of Object.entries(settings)) {
    if (profileKey(key)) fields[key] = { value, updatedAt: 1 }
  }
  return { "settings.json": settings, "preferences.json": { version: 1, fields } }
}

const pick = (obj, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(obj, k)).map(k => [k, obj[k]]))
export const appearance = `theme themeId themeVariant lightThemeId darkThemeId useSystemTheme locale
  desktopVibrancy desktopWindowControlsPosition desktopWindowControlsStyle padding cornerRadius fontSize
  terminalFontSize chatFontSize editorFontSize uiFont monoFont uiFontWeight chatWidth wideChatLayoutEnabled
  layoutAnimations alwaysShowScrollbars sidebarEdgePeekEnabled sidebarSessionGroupingMode sidebarShowRecentSection
  sidebarProjectDisplayMode sidebarProjectSortOrder sidebarWorktreeNameByBranch sidebarSessionBatchSize
  sidebarSections sidebarPinLists sidebarHiddenSections sidebarPageOrder sidebarHiddenPages
  sessionTabsEnabled sessionTabsPerWorkspace sessionWorkEnabled sessionWorkKeepInGroup promptNavigatorEnabled
  chatRenderMode activityRenderMode userMessageRenderingMode toolJsonViewMode mermaidRenderingMode
  expandAllSteps keepStepNotes keepEarlierReplies showReasoningTraces expandReasoningWhileStreaming
  collapsibleThinkingBlocks showExpandedBashTools showExpandedEditTools showSplitAssistantMessageActions
  showTurnChangedFiles showToolFileIcons messageLimit codeBlockLineWrap tableCellWrap inputBarOffset
  timeFormatPreference weekStartPreference diffLayoutPreference diffViewMode diffWrapLines diffHideWhitespace
  diffFileListMode diffFileTreeWidth fileTreeSide gitChangesViewMode gitChangesViewModeExplicit directoryShowHidden filesViewShowGitignored
  expandedEditorToolbar fileEditorWrapLines inputSpellcheckEnabled workStatusPanelEnabled workStatusSectionOrder
  workStatusSectionOrderExplicit workStatusHiddenSections workStatusHiddenSectionsExplicit
  collapsibleUserMessages stickyUserHeader messageStreamTransport usageDisplayMode`.split(/\s+/)
const layout = `isSidebarOpen sidebarWidth sidebarFoldedForExpandedZone sidebarSection contextRailOrder
  contextRailHiddenSurfaces contextSurfaceZones contextEditorTreeVisible contextEditorVisible contextEditorTreeWidth
  gitSidebarWidth workflowsSidebarWidth contextZoneSizes contextZoneExpandedChatSizes workStatusExpandedSections
  messageQueueExpanded workStatusScrollTop`.split(/\s+/)

function panel(source, mapPath) {
  const ids = new Map()
  const tabs = []
  for (const [i, tab] of source.tabs.entries()) {
    // Browser, terminal and extension surfaces must not start anything on restore.
    const placeholder = ["browser", "terminal"].includes(tab.mode) || tab.mode.startsWith("plugin:")
    const mode = placeholder ? "file" : tab.mode
    const targetPath = mode === "file" ? mapPath(tab.targetPath || tab.id) : null
    const dedupeKey = targetPath ?? (tab.id === mode ? mode : `view-${i}`)
    const id = mode === dedupeKey ? mode : `${mode}:${dedupeKey}`
    ids.set(tab.id, id)
    tabs.push({ mode, targetPath, dedupeKey, id, touchedAt: tab.touchedAt, readOnly: true,
      targetDirectory: tab.targetDirectory ? mapPath(tab.targetDirectory) : null })
  }
  const zone = z => ({ isOpen: z.isOpen, expanded: z.expanded, activeTabId: ids.get(z.activeTabId) ?? null })
  const zones = Object.fromEntries(Object.entries(source.zones ?? {}).map(([key, value]) => [key, zone(value)]))
  return { ...zone(source), touchedAt: source.touchedAt, tabs, zones }
}

function layoutSeed(source, { session, mapPath }) {
  const storage = {}
  const ui = source["ui-store"]
  const panels = Object.entries(ui.state.contextPanelByDirectory ?? {})
  const state = pick(ui.state, [...appearance, ...layout])
  state.contextPanelByDirectory = Object.fromEntries(panels.map(([key, value]) => [mapPath(key), panel(value, mapPath)]))
  storage["ui-store"] = JSON.stringify({ version: ui.version, state })
  const tabs = source["session-tabs-store"]
  const scope = key => key.replace(/\|\/.*$/, path => `|${mapPath(path.slice(1))}`)
  const tabSet = t => ({
    tabIds: t.tabIds.filter(id => session(id)),
    previewTabId: session(t.previewTabId) ? t.previewTabId : null,
  })
  if (tabs) {
    const sets = Object.fromEntries(Object.entries(tabs.state.sets).map(([key, value]) => [scope(key), tabSet(value)]))
    storage["session-tabs-store"] = JSON.stringify({ version: tabs.version, state: {
      ...tabSet(tabs.state), scope: scope(tabs.state.scope), sets,
    } })
  }
  const rewrite = key => key.replace(/\/.*$/, path => mapPath(path))
  for (const [key, value] of Object.entries(source)) {
    if (!key.startsWith("oc.sessions.")) continue
    const mapped = Array.isArray(value)
      ? value.filter(id => !id.startsWith("ses_") || session(id)).map(rewrite)
      : Object.fromEntries(Object.entries(value)
        .filter(([, id]) => typeof id !== "string" || session(id))
        .map(([name, item]) => [rewrite(name), Array.isArray(item) ? item.map(rewrite) : item]))
    storage[key] = JSON.stringify(mapped)
  }
  return storage
}

export function preferences(dataset) {
  const directory = join(homedir(), ".config/openchamber")
  const load = file => JSON.parse(readFileSync(join(directory, file), "utf8"))
  const instance = load("settings.json")
  const profile = JSON.parse(readFileSync(join(directory, "preferences.json"), "utf8").replace(/^\uFEFF/, ""))
  const config = desktopSettings(instance, profile)
  const nodes = load("nodes/nodes.json").nodes
  const machines = nodes.map((node, i) => ({ id: node.id, name: `Machine ${i + 1}`, connected: false }))
  const source = readLayout()
  const storage = layoutSeed(source, dataset)
  const sourceFolders = load("sessions-directories.json")
  const folderId = id => id?.replace(/\/.*$/, path => dataset.mapPath(path)) ?? null
  const folders = {
    ...pick(sourceFolders, ["version", "updatedAt"]),
    collapsedFolderIds: sourceFolders.collapsedFolderIds.map(folderId),
    foldersMap: Object.fromEntries(Object.entries(sourceFolders.foldersMap).map(([key, list]) => [
      key.replace(/\/.*$/, path => dataset.mapPath(path)),
      list.map(f => ({ id: folderId(f.id), parentId: folderId(f.parentId), name: f.name, createdAt: f.createdAt,
        sessionIds: f.sessionIds.filter(id => dataset.session(id)) })),
    ])),
  }
  const ui = pick(config, appearance)
  const settings = {
    ...ui, activeProjectId: config.activeProjectId,
    desktopWindowState: pick(config.desktopWindowState, ["width", "height", "x", "y", "maximized", "fullscreen"]),
    projects: config.projects.map(p => ({
      ...pick(p, ["id", "label", "icon", "iconBackground", "addedAt", "lastOpenedAt", "sidebarCollapsed"]),
      path: dataset.mapPath(p.path),
    })),
    desktopInitialHostChoiceCompleted: true, openCodeProjectImportCompleted: true, autoSaveEnabled: false,
    autoDeleteEnabled: false, nativeNotificationsEnabled: false, permissionAutoAccept: { sessions: {}, revision: 0 },
    usageAutoRefresh: false, messageSearchEnabled: false, agentControlToolEnabled: false,
  }
  if (config.lastDirectory) settings.lastDirectory = dataset.mapPath(config.lastDirectory)
  const tabs = storage["session-tabs-store"]
  const panels = state => Object.values(state.contextPanelByDirectory ?? {}).reduce((n, p) => n + p.tabs.length, 0)
  const counts = {
    folders: Object.values(folders.foldersMap).flat().length,
    sourceFolderMembers: Object.values(sourceFolders.foldersMap).flat().reduce((n, f) => n + f.sessionIds.length, 0),
    folderMembers: Object.values(folders.foldersMap).flat().reduce((n, f) => n + f.sessionIds.length, 0),
    projects: settings.projects.length, machines: machines.length, appearanceKeys: Object.keys(ui).length,
    desktopOverrides: appearance.filter(key => profile.fields[key]?.surfaces?.desktop).length,
    sourceProjects: config.projects.length, sourceStorageKeys: Object.keys(source).length,
    sourceTabCount: source["session-tabs-store"]?.state.tabIds.length ?? 0,
    sourceContextTabs: panels(source["ui-store"].state),
    contextTabs: panels(JSON.parse(storage["ui-store"]).state),
    storageKeys: Object.keys(storage).length, tabCount: tabs ? JSON.parse(tabs).state.tabIds.length : 0,
    sidebarKeys: Object.keys(storage).filter(k => k.startsWith("oc.sessions.")).length,
  }
  return { settings, storage, machines, counts, folders }
}
