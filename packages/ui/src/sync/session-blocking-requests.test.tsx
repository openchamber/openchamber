import { describe, expect, spyOn, test } from 'bun:test'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { OpenCode } from '@opencode/client'
import { opencodeClient } from '@/lib/opencode/client'
import type { FormRequest, PermissionRequest, Session } from '@/lib/opencode/model'
import { useConfigStore } from '@/stores/useConfigStore'
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore'
import { useProjectsStore } from '@/stores/useProjectsStore'
import { ChildStoreManager } from './child-store'
import { useChildStoreManager } from './directory-sync-hooks'
import { applyDirectoryEvent } from './event-reducer'
import { applyGlobalBlockingRequestEvents, readHostBlockingRequestsSnapshot, resetGlobalBlockingRequests } from './global-blocking-requests'
import { SyncProvider, useDirectoryStore, useSessionBlockingRequests, useScopedBlockingPermissions, useScopedBlockingForms } from './sync-context'
import { installHookTestDom } from '../components/session/sidebar/test-utils/testDom'

// The provider has no current directory to bootstrap; the two scoped stores
// receive only the live bucket writes made by these tests.
const CURRENT_DIR = '/workspace'
const PARENT_DIR = '/repo'
const CHILD_DIR = '/worktrees/feature'

const createSdk = () => OpenCode.make({
  baseUrl: 'https://sync.test',
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname
    if (path.endsWith('/event')) {
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } })
    }
    const body = path.endsWith('/location')
      ? { directory: CURRENT_DIR, project: { id: 'project', directory: CURRENT_DIR, canonical: CURRENT_DIR } }
      : path.endsWith('/session/active') ? {}
      : { data: [] }
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  },
})

const permission = (id: string, sessionID: string): PermissionRequest => ({ id, sessionID, action: 'bash', resources: [] })
const form = (id: string, sessionID: string): FormRequest => ({ id, sessionID, title: 'Answer', fields: [{ key: 'answer', type: 'boolean' }] })

const childSession: Session = {
  id: 'child', projectID: 'project', directory: CHILD_DIR, title: 'child', time: { created: 1, updated: 1 }, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
}

type ProbeStores = {
  parent: ReturnType<typeof useDirectoryStore>
  child: ReturnType<typeof useDirectoryStore>
}

let stores: ProbeStores | null = null
let rendered: { hasPermission: boolean; hasForm: boolean } | null = null
let renderCount = 0
type ComposerRequests = { permissions: PermissionRequest[]; forms: FormRequest[] }
let composerRequests: ComposerRequests
let manager: ChildStoreManager
let draftForms: FormRequest[]

const session = (id: string, directory: string, parentID?: string): Session => ({
  id, directory, parentID, projectID: 'project', title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
})

/**
 * A collapsed row subscribes to its own bucket plus every hidden descendant's;
 * an expanded row subscribes to its own only. `includeChild` is that difference.
 */
const CountsProbe = ({ includeChild }: { includeChild: boolean }) => {
  const parentStore = useDirectoryStore(PARENT_DIR, { bootstrap: false })
  const childStore = useDirectoryStore(CHILD_DIR, { bootstrap: false })
  stores = { parent: parentStore, child: childStore }
  // Stable identity: the hook keys its store resolution and pinning on this array.
  const scopes = React.useMemo(() => (includeChild
    ? [
        { directory: PARENT_DIR, sessionIDs: ['parent'] },
        { directory: CHILD_DIR, sessionIDs: ['child'] },
      ]
    : [{ directory: PARENT_DIR, sessionIDs: ['parent'] }]), [includeChild])
  rendered = useSessionBlockingRequests(scopes)
  renderCount += 1
  return null
}

const ComposerProbe = () => {
  manager = useChildStoreManager()
  composerRequests = {
    permissions: useScopedBlockingPermissions('parent', PARENT_DIR),
    forms: useScopedBlockingForms('parent', PARENT_DIR),
  }
  draftForms = useScopedBlockingForms(null, PARENT_DIR)
  return null
}

const withProbe = async (includeChild: boolean, assert: () => Promise<void>, options?: { coldVSCode?: boolean }) => {
  const dom = installHookTestDom()
  const previousSurface = window.__OPENCHAMBER_SURFACE__
  window.__OPENCHAMBER_SURFACE__ = 'desktop'
  if (options?.coldVSCode) Object.assign(window, { __VSCODE_CONFIG__: { workspaceFolder: PARENT_DIR } })
  const homeInfo = spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/home' })
  const home = spyOn(opencodeClient, 'getFilesystemHome').mockResolvedValue('/home')
  const location = spyOn(opencodeClient, 'getLocation').mockResolvedValue({
    directory: CURRENT_DIR,
    project: { id: 'project', directory: CURRENT_DIR, canonical: CURRENT_DIR },
  })
  const config = spyOn(opencodeClient, 'getConfig').mockResolvedValue({})
  const projects = spyOn(opencodeClient, 'listProjects').mockResolvedValue([])
  const bootstrap = spyOn(ChildStoreManager.prototype, 'requestBootstrap').mockImplementation(() => undefined)
  const root = createRoot(dom.container)
  stores = null
  rendered = null
  renderCount = 0
  try {
    await act(async () => root.render(
      <SyncProvider sdk={createSdk()} directory="">
        {options?.coldVSCode ? null : <CountsProbe includeChild={includeChild} />}
        <ComposerProbe />
      </SyncProvider>,
    ))
    await assert()
  } finally {
    await act(async () => root.unmount())
    homeInfo.mockRestore()
    home.mockRestore()
    location.mockRestore()
    config.mockRestore()
    projects.mockRestore()
    bootstrap.mockRestore()
    window.__OPENCHAMBER_SURFACE__ = previousSurface
    if (options?.coldVSCode) Reflect.deleteProperty(window, '__VSCODE_CONFIG__')
    dom.restore()
  }
}

describe('useSessionBlockingRequests', () => {
  test('reads uncovered pending descendants in admitted directories and admitted lineages', async () => {
    const previousEntities = useGlobalSessionsStore.getState().entityById
    const previousProjects = useProjectsStore.getState().projects
    const childPermission = permission('pending-child', 'child')
    const detachedPermission = permission('pending-detached', 'detached')
    const detachedForm = form('pending-detached-form', 'detached')
    const listPermissions = spyOn(opencodeClient, 'listPendingPermissions').mockImplementation(async (options) => (
      options?.directories?.includes(CHILD_DIR) ? [childPermission]
        : options?.directories?.includes('/unadmitted') ? [detachedPermission] : []
    ))
    const listForms = spyOn(opencodeClient, 'listPendingForms').mockImplementation(async (options) => (
      options?.directories?.includes('/unadmitted') ? [detachedForm] : []
    ))
    resetGlobalBlockingRequests()
    try {
      await withProbe(true, async () => {
        await act(async () => {
          useProjectsStore.setState({ projects: [
            { id: 'parent-project', path: PARENT_DIR, addedAt: 1 },
            { id: 'child-project', path: CHILD_DIR, addedAt: 1 },
            { id: 'other-project', path: '/unrelated', addedAt: 1 },
          ] })
          stores!.child.setState({ status: 'complete', requestCoverage: new Set(['covered']) })
          useGlobalSessionsStore.setState({ entityById: new Map([
            ['parent', session('parent', PARENT_DIR)],
            ['child', session('child', CHILD_DIR, 'parent')],
            ['covered', session('covered', CHILD_DIR, 'parent')],
            ['unrelated', session('unrelated', '/unrelated')],
            ['detached', session('detached', '/unadmitted', 'parent')],
          ]) })
          applyGlobalBlockingRequestEvents(CHILD_DIR, [{
            type: 'permission.asked',
            properties: childPermission,
          }, {
            type: 'permission.asked',
            properties: permission('stale-covered', 'covered'),
          }])
          applyGlobalBlockingRequestEvents('/unrelated', [{
            type: 'permission.asked',
            properties: permission('pending-unrelated', 'unrelated'),
          }])
          applyGlobalBlockingRequestEvents('/unadmitted', [{
            type: 'permission.asked',
            properties: permission('pending-detached', 'detached'),
          }])
        })
        expect(composerRequests.permissions).toEqual([detachedPermission, childPermission])
        expect(composerRequests.forms).toEqual([detachedForm])
        expect(listPermissions.mock.calls.flatMap(([options]) => options?.directories ?? []).filter((dir) => dir !== PARENT_DIR)).toEqual([CHILD_DIR, '/unadmitted'])
        expect(manager.getChild('/unrelated')).toBeUndefined()
        expect(manager.getChild('/unadmitted')).toBeUndefined()
        await act(async () => {
          applyGlobalBlockingRequestEvents(CHILD_DIR, [{
            type: 'permission.asked',
            properties: permission('another-stale-covered', 'covered'),
          }])
        })
        expect(listPermissions.mock.calls.filter(([options]) => options?.directories?.includes(CHILD_DIR))).toHaveLength(1)
      })
    } finally {
      listPermissions.mockRestore()
      listForms.mockRestore()
      resetGlobalBlockingRequests()
      useGlobalSessionsStore.setState({ entityById: previousEntities })
      useProjectsStore.setState({ projects: previousProjects })
    }
  })

  test('uses cold ancestor metadata without loading its directory (#5490)', async () => {
    const previousEntities = useGlobalSessionsStore.getState().entityById
    const previousProjects = useProjectsStore.getState().projects
    try {
      await withProbe(true, async () => {
        const request = permission('grandchild-permission', 'grandchild')
        await act(async () => {
          useProjectsStore.setState({ projects: [{ id: 'child-project', path: CHILD_DIR, addedAt: 1 }] })
          stores!.parent.setState({ session: [session('parent', PARENT_DIR)] })
          stores!.child.setState({
            session: [session('grandchild', CHILD_DIR, 'middle')],
            permission: { grandchild: [request] },
          })
        })
        expect(composerRequests.permissions).toEqual([])
        await act(async () => {
          useGlobalSessionsStore.setState({ entityById: new Map([
            ['middle', session('middle', '/cold-middle', 'parent')],
          ]) })
        })
        expect(composerRequests.permissions).toEqual([request])
        expect(manager.getChild('/cold-middle')).toBeUndefined()
      })
    } finally {
      useGlobalSessionsStore.setState({ entityById: previousEntities })
      useProjectsStore.setState({ projects: previousProjects })
    }
  })

  test('cold VS Code attach retries failed discovery on reconnect and clears recovered child requests', async () => {
    const previousEntities = useGlobalSessionsStore.getState().entityById
    const previousProjects = useProjectsStore.getState().projects
    const wasConnected = useConfigStore.getState().isConnected
    const childPermission = permission('cold-permission', 'child')
    const childForm = form('cold-question', 'child')
    const active = spyOn(opencodeClient, 'getActiveSessionStatuses').mockResolvedValueOnce(null)
      .mockResolvedValue({ child: { type: 'busy' }, unrelated: { type: 'busy' } })
    const listPermissions = spyOn(opencodeClient, 'listPendingPermissions').mockImplementation(async (options) => (
      options?.directories?.includes(CHILD_DIR) ? [childPermission] : []
    ))
    const listForms = spyOn(opencodeClient, 'listPendingForms').mockImplementation(async (options) => (
      options?.directories?.includes(CHILD_DIR) ? [childForm] : []
    ))
    resetGlobalBlockingRequests()
    useConfigStore.setState({ isConnected: false })
    try {
      await withProbe(false, async () => {
        expect(manager.getChild(CHILD_DIR)).toBeUndefined()
        await act(async () => {
          useProjectsStore.setState({ projects: [
            { id: 'child-project', path: CHILD_DIR, addedAt: 1 },
            { id: 'other-project', path: '/unrelated', addedAt: 1 },
          ] })
          useGlobalSessionsStore.setState({ entityById: new Map([
            ['parent', session('parent', PARENT_DIR)],
            ['child', session('child', CHILD_DIR, 'parent')],
            ['unrelated', session('unrelated', '/unrelated')],
          ]) })
        })
        expect(composerRequests.permissions).toEqual([])
        expect(composerRequests.forms).toEqual([])
        expect(manager.getChild(CHILD_DIR)).toBeUndefined()
        await act(async () => useConfigStore.setState({ isConnected: true }))
        expect(composerRequests.permissions).toEqual([childPermission])
        expect(composerRequests.forms).toEqual([childForm])
        expect(manager.getChild('/unrelated')).toBeUndefined()
        expect(active.mock.calls.filter(([directory]) => directory === undefined)).toHaveLength(2)
        expect(listForms.mock.calls.filter(([options]) => options?.directories?.includes(CHILD_DIR))).toHaveLength(1)
        expect(listPermissions.mock.calls.filter(([options]) => options?.directories?.includes(CHILD_DIR))).toHaveLength(1)

        const childStore = manager.getChild(CHILD_DIR)!
        await act(async () => {
          childStore.setState((state) => {
            const next = { ...state, form: { ...state.form }, permission: { ...state.permission } }
            applyDirectoryEvent(next, { type: 'permission.replied', properties: { sessionID: 'child', requestID: childPermission.id } })
            applyDirectoryEvent(next, { type: 'form.settled', properties: { sessionID: 'child', formID: childForm.id } })
            return next
          })
        })
        expect(composerRequests.permissions).toEqual([])
        expect(composerRequests.forms).toEqual([])
      }, { coldVSCode: true })
    } finally {
      active.mockRestore()
      listForms.mockRestore()
      listPermissions.mockRestore()
      resetGlobalBlockingRequests()
      useGlobalSessionsStore.setState({ entityById: previousEntities })
      useProjectsStore.setState({ projects: previousProjects })
      useConfigStore.setState({ isConnected: wasConnected })
    }
  })

  test('cold VS Code discovery surfaces a detached descendant through its admitted lineage', async () => {
    const previousEntities = useGlobalSessionsStore.getState().entityById
    const previousProjects = useProjectsStore.getState().projects
    const wasConnected = useConfigStore.getState().isConnected
    const detachedPermission = permission('cold-detached-permission', 'detached')
    const active = spyOn(opencodeClient, 'getActiveSessionStatuses').mockResolvedValueOnce(null)
      .mockResolvedValue({ detached: { type: 'busy' } })
    const listPermissions = spyOn(opencodeClient, 'listPendingPermissions').mockImplementation(async (options) => (
      options?.directories?.includes('/unadmitted') ? [detachedPermission] : []
    ))
    const listForms = spyOn(opencodeClient, 'listPendingForms').mockResolvedValue([])
    resetGlobalBlockingRequests()
    useConfigStore.setState({ isConnected: false })
    try {
      await withProbe(false, async () => {
        await act(async () => {
          useProjectsStore.setState({ projects: [{ id: 'parent-project', path: PARENT_DIR, addedAt: 1 }] })
          useGlobalSessionsStore.setState({ entityById: new Map([
            ['parent', session('parent', PARENT_DIR)],
            ['detached', session('detached', '/unadmitted', 'parent')],
          ]) })
        })
        expect(composerRequests.permissions).toEqual([])
        await act(async () => useConfigStore.setState({ isConnected: true }))
        expect(composerRequests.permissions).toEqual([detachedPermission])
        expect(manager.getChild('/unadmitted')).toBeUndefined()
        expect(listPermissions.mock.calls.filter(([options]) => options?.directories?.includes('/unadmitted'))).toHaveLength(1)
      }, { coldVSCode: true })
    } finally {
      active.mockRestore()
      listForms.mockRestore()
      listPermissions.mockRestore()
      resetGlobalBlockingRequests()
      useGlobalSessionsStore.setState({ entityById: previousEntities })
      useProjectsStore.setState({ projects: previousProjects })
      useConfigStore.setState({ isConnected: wasConnected })
    }
  })

  test('keeps local form order and location forms while preserving a child form with the same ID', async () => {
    const previousProjects = useProjectsStore.getState().projects
    try {
      await withProbe(true, async () => {
        const own = form('same', 'parent')
        const child = form('same', 'child')
        const localChild = form('local-child', 'local')
        const elicitation = form('local-elicitation', 'global')
        await act(async () => {
          useProjectsStore.setState({ projects: [{ id: 'child-project', path: CHILD_DIR, addedAt: 1 }] })
          stores!.parent.setState({
            session: [session('local', PARENT_DIR, 'parent'), session('parent', PARENT_DIR)],
            form: { local: [localChild], parent: [own], global: [elicitation] },
          })
          stores!.child.setState({
            session: [session('child', CHILD_DIR, 'parent')],
            form: { child: [child, child], global: [form('remote-elicitation', 'global')] },
          })
        })
        expect(composerRequests.forms).toEqual([own, localChild, child, elicitation])
        expect(draftForms).toEqual([])
        const previous = composerRequests.forms
        await act(async () => stores!.child.setState({ permission: { unrelated: [permission('unrelated', 'unrelated')] } }))
        expect(composerRequests.forms).toBe(previous)
        await act(async () => stores!.parent.setState({ form: { global: [elicitation] } }))
        expect(composerRequests.forms).toEqual([child, elicitation])
        await act(async () => stores!.child.setState({ form: {} }))
        expect(composerRequests.forms).toEqual([elicitation])
      })
    } finally {
      useProjectsStore.setState({ projects: previousProjects })
    }
  })

  test('rolls a hidden cross-directory subagent permission up to its collapsed parent (#2247)', async () => {
    await withProbe(true, async () => {
      // An unbootstrapped store contributes nothing rather than inventing a request.
      expect(rendered).toEqual({ hasPermission: false, hasForm: false })

      await act(async () => stores!.child.setState({ permission: { child: [permission('child-permission', 'child')] } }))

      // Delivered through the permission sidecar channel rather than a
      // re-render of the whole tree.
      expect(rendered?.hasPermission).toBe(true)

      const previousRenders = renderCount
      await act(async () => stores!.child.setState({
        permission: { ...stores!.child.getState().permission, unrelated: [permission('other', 'unrelated')] },
      }))
      expect(renderCount).toBe(previousRenders)

      await act(async () => stores!.child.setState({ permission: { child: [] } }))
      expect(rendered?.hasPermission).toBe(false)
    })
  })

  test('keeps an expanded parent scoped to the parent row', async () => {
    await withProbe(false, async () => {
      await act(async () => stores!.child.setState({ permission: { child: [permission('child-permission', 'child')] } }))
      expect(rendered?.hasPermission).toBe(false)

      await act(async () => stores!.parent.setState({ permission: { parent: [permission('parent-permission', 'parent')] } }))
      expect(rendered?.hasPermission).toBe(true)
    })
  })

  test('tracks forms and permissions independently, and more of the same kind does not re-render', async () => {
    await withProbe(true, async () => {
      await act(async () => stores!.child.setState({ form: { child: [form('child-form-1', 'child')] } }))
      expect(rendered).toEqual({ hasPermission: false, hasForm: true })

      const previousRenders = renderCount
      await act(async () => stores!.child.setState({
        form: { child: [form('child-form-1', 'child'), form('child-form-2', 'child')] },
      }))
      expect(renderCount).toBe(previousRenders)
    })
  })

  test('shows a form the host seed found waiting in a directory this client never opened (#5098)', async () => {
    resetGlobalBlockingRequests()
    try {
      await withProbe(true, async () => {
        expect(rendered).toEqual({ hasPermission: false, hasForm: false })

        // The startup seed, not a live event: the unbootstrapped store stays empty.
        await act(async () => { await readHostBlockingRequestsSnapshot(async () => ({
          sessions: {},
          pending: { child: { permissions: [], forms: [{ id: 'seeded-form', sessionID: 'child', title: 'Answer' }], pages: [] } },
          serverTime: 0,
        }), () => CHILD_DIR) })
        expect(stores!.child.getState().form.child).toBeUndefined()
        expect(rendered).toEqual({ hasPermission: false, hasForm: true })

        await act(async () => applyGlobalBlockingRequestEvents(CHILD_DIR, [
          { type: 'form.settled', properties: { sessionID: 'child', formID: 'seeded-form' } },
        ]))
        expect(rendered?.hasForm).toBe(false)
      })
    } finally {
      resetGlobalBlockingRequests()
    }
  })

  test('shows a permission the host seed found waiting in a directory this client never opened', async () => {
    resetGlobalBlockingRequests()
    try {
      await withProbe(true, async () => {
        await act(async () => { await readHostBlockingRequestsSnapshot(async () => ({
          sessions: {},
          pending: { child: { permissions: [{ id: 'seeded-permission', sessionID: 'child', action: 'bash', resources: ['*'] }], forms: [], pages: [] } },
          serverTime: 0,
        }), () => CHILD_DIR) })
        expect(stores!.child.getState().permission.child).toBeUndefined()
        expect(rendered).toEqual({ hasPermission: true, hasForm: false })
      })
    } finally {
      resetGlobalBlockingRequests()
    }
  })

  test('a store whose bootstrap completed outranks a form the index still holds', async () => {
    resetGlobalBlockingRequests()
    try {
      await withProbe(true, async () => {
        // The index kept a form whose `form.settled` event was lost.
        await act(async () => { await readHostBlockingRequestsSnapshot(async () => ({
          sessions: {},
          pending: { child: { permissions: [], forms: [{ id: 'answered-form', sessionID: 'child', title: 'Answer' }], pages: [] } },
          serverTime: 0,
        }), () => CHILD_DIR) })
        expect(rendered?.hasForm).toBe(true)

        // The directory's own bootstrap read its pending forms and found none.
        await act(async () => stores!.child.setState({ status: 'complete', session: [childSession], requestCoverage: new Set(['child']) }))
        expect(rendered?.hasForm).toBe(false)

        // A form the complete store holds still shows.
        await act(async () => stores!.child.setState({ form: { child: [form('live-form', 'child')] } }))
        expect(rendered?.hasForm).toBe(true)
      })
    } finally {
      resetGlobalBlockingRequests()
    }
  })
})
