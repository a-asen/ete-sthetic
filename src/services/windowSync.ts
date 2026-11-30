import { emit, listen } from '@tauri-apps/api/event'

export type WindowSyncModule = 'tasks' | 'calendar' | 'contacts'

export interface WindowSyncPayload {
  // Per-JS-context random id. Tauri may deliver an emitted event back to
  // the sender window, and BroadcastChannel always does; listeners ignore
  // events whose origin matches their own.
  origin: string
  module: WindowSyncModule
  collectionUid: string
}

const EVENT_NAME = 'ete-sthetic:collection-changed'
const BC_CHANNEL = 'ete-sthetic-collection-changed'

// A stable, per-JS-context origin. Random + time keeps different tabs,
// reloads, and separate windows distinct while remaining deterministic for
// the lifetime of this module import.
const CONTEXT_ORIGIN = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

let broadcastChannel: BroadcastChannel | null = null

function hasTauriEvents(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function getBroadcastChannel(): BroadcastChannel | null {
  if (broadcastChannel) return broadcastChannel
  try {
    if (typeof BroadcastChannel === 'undefined') return null
    broadcastChannel = new BroadcastChannel(BC_CHANNEL)
    return broadcastChannel
  } catch {
    return null
  }
}

/**
 * Notify every other ete-sthetic window (main + popped-out single-module
 * windows) that a collection has changed after a successful write.
 *
 * Errors from the event plumbing are caught and ignored — this is a
 * best-effort invalidation, not a critical data path. The caller MUST
 * only call this after the server transaction has completed successfully.
 */
export function emitCollectionChanged(
  module: WindowSyncModule,
  collectionUid: string,
): void {
  const payload: WindowSyncPayload = {
    origin: CONTEXT_ORIGIN,
    module,
    collectionUid,
  }

  const postFallback = () => {
    const bc = getBroadcastChannel()
    if (!bc) return
    try {
      bc.postMessage(payload)
    } catch {
      // BroadcastChannel can be blocked by storage restrictions.
    }
  }

  // Use one transport per context. Using both in Tauri could deliver the
  // same invalidation twice and trigger a redundant second delta-sync.
  if (!hasTauriEvents()) {
    postFallback()
    return
  }
  try {
    void emit(EVENT_NAME, payload).catch(postFallback)
  } catch {
    postFallback()
  }
}

export type UnlistenFn = () => void

/**
 * Subscribe to cross-window collection-change notifications for a single
 * module. The returned unlisten function is safe to call from a React
 * effect cleanup.
 */
export async function onCollectionChanged(
  module: WindowSyncModule,
  callback: (collectionUid: string) => void,
): Promise<UnlistenFn> {
  const unlistens: UnlistenFn[] = []

  let usingTauri = false
  // Tauri v2 event bus: covers webview windows in the same app.
  if (hasTauriEvents()) {
    try {
      const tauriUnlisten = await listen<WindowSyncPayload>(EVENT_NAME, (event) => {
        if (event.payload.origin === CONTEXT_ORIGIN) return
        if (event.payload.module !== module) return
        callback(event.payload.collectionUid)
      })
      unlistens.push(tauriUnlisten)
      usingTauri = true
    } catch {
      // Permission/channel failure falls through to the browser transport.
    }
  }

  // BroadcastChannel fallback: covers plain-browser tabs/windows. Subscribe
  // only when Tauri is absent or failed, so a write cannot be handled twice.
  const bc = usingTauri ? null : getBroadcastChannel()
  if (bc) {
    const onMessage = (event: MessageEvent<WindowSyncPayload>) => {
      const payload = event.data
      if (!payload || typeof payload !== 'object') return
      if (payload.origin === CONTEXT_ORIGIN) return
      if (payload.module !== module) return
      callback(payload.collectionUid)
    }
    bc.addEventListener('message', onMessage)
    unlistens.push(() => bc.removeEventListener('message', onMessage))
  }

  return () => {
    for (const fn of unlistens) {
      try {
        fn()
      } catch {
        // Cleanup failures must not break effect teardown.
      }
    }
  }
}
