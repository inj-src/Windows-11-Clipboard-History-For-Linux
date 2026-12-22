import { useState, useEffect, useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen, UnlistenFn } from '@tauri-apps/api/event'
import type { ClipboardItem } from '../types/clipboard'

/**
 * Hook for managing clipboard history
 */
export function useClipboardHistory() {
  const [history, setHistory] = useState<ClipboardItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const hasLoadedRef = useRef(false)
  // A failed paste happens after the popup closed, so it is shown at the next opening
  const showErrorOnOpenRef = useRef(false)

  // Fetch initial history
  const fetchHistory = useCallback(async () => {
    try {
      const items = await invoke<ClipboardItem[]>('get_history')
      hasLoadedRef.current = true
      setHistory(items)
      setError(null)
      setLoadFailed(false)
    } catch (err) {
      console.error('[useClipboardHistory] Failed to load history:', err)
      if (hasLoadedRef.current) setError('Could not refresh the history.')
      else setLoadFailed(true)
    } finally {
      setIsLoading(false)
    }
  }, [])

  // Clear all history
  const clearHistory = useCallback(async () => {
    try {
      await invoke('clear_history')
      setError(null)
      setHistory((prev) => prev.filter((item) => item.pinned))
    } catch (err) {
      console.error('[useClipboardHistory] Failed to clear history:', err)
      setError('Could not clear the history.')
    }
  }, [])

  // Delete a specific item
  const deleteItem = useCallback(async (id: string) => {
    try {
      await invoke('delete_item', { id })
      setError(null)
      setHistory((prev) => prev.filter((item) => item.id !== id))
    } catch (err) {
      console.error('[useClipboardHistory] Failed to delete item:', err)
      setError('Could not delete the item.')
    }
  }, [])

  // Toggle pin status
  const togglePin = useCallback(
    async (id: string) => {
      try {
        const updatedItem = await invoke<ClipboardItem>('toggle_pin', { id })
        if (updatedItem) {
          setHistory((prev) => {
            // Remove the item from its current position
            const otherItems = prev.filter((item) => item.id !== id)
            const pinnedItems = otherItems.filter((item) => item.pinned)
            const unpinnedItems = otherItems.filter((item) => !item.pinned)

            if (updatedItem.pinned) {
              // Item was pinned - add to the end of pinned items (top of list)
              return [...pinnedItems, updatedItem, ...unpinnedItems]
            } else {
              // Item was unpinned - insert in correct position by timestamp
              const allUnpinned = [updatedItem, ...unpinnedItems]
              allUnpinned.sort(
                (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
              )
              return [...pinnedItems, ...allUnpinned]
            }
          })
        } else {
          // Item not found - refresh history
          console.warn('[useClipboardHistory] Toggle pin returned null, refreshing history')
          await fetchHistory()
        }
      } catch (err) {
        console.warn('[useClipboardHistory] Toggle pin failed, refreshing history:', err)
        await fetchHistory()
        setError('Could not change the pin.')
      }
    },
    [fetchHistory]
  )

  // Paste an item
  const pasteItem = useCallback(
    async (id: string) => {
      try {
        await invoke('paste_item', { id })
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err)
        console.warn('[useClipboardHistory] Paste failed, refreshing history:', errorMessage)
        // If paste failed due to item not found, refresh history
        // The backend already emits history-sync event, but we fetch as backup
        await fetchHistory()
        showErrorOnOpenRef.current = true
        setError('Could not paste the item.')
      }
    },
    [fetchHistory]
  )

  // Listen for clipboard changes
  useEffect(() => {
    fetchHistory()

    let isMounted = true
    let unlistenChanged: UnlistenFn | undefined
    let unlistenCleared: UnlistenFn | undefined
    let unlistenSync: UnlistenFn | undefined

    const setupListeners = async () => {
      const uChanged = await listen<ClipboardItem>('clipboard-changed', async () => {
        // Backend emits the event and already enforces trimming. Fetch full history
        // to keep frontend in sync with backend limits and ordering.
        try {
          await fetchHistory()
        } catch (e) {
          console.warn('[useClipboardHistory] Failed to refresh history on clipboard-changed', e)
        }
      })
      if (!isMounted) {
        uChanged()
      } else {
        unlistenChanged = uChanged
      }

      const uCleared = await listen('history-cleared', async () => {
        console.log('[useClipboardHistory] history-cleared event received')
        try {
          await fetchHistory()
        } catch (e) {
          console.warn('[useClipboardHistory] Failed to refresh history on history-cleared', e)
        }
      })
      if (!isMounted) {
        uCleared()
      } else {
        unlistenCleared = uCleared
      }

      const uSync = await listen<ClipboardItem[]>('history-sync', async (event) => {
        console.log('[useClipboardHistory] history-sync event received')
        hasLoadedRef.current = true
        setHistory(event.payload)
        setLoadFailed(false)
      })
      if (!isMounted) {
        uSync()
      } else {
        unlistenSync = uSync
      }
    }

    setupListeners()

    return () => {
      isMounted = false
      unlistenChanged?.()
      unlistenCleared?.()
      unlistenSync?.()
    }
  }, [fetchHistory])

  useEffect(() => {
    const unlisten = listen('window-shown', () => {
      if (!showErrorOnOpenRef.current) setError(null)
      showErrorOnOpenRef.current = false
    })
    return () => {
      unlisten.then((fn) => fn())
    }
  }, [])

  const dismissError = useCallback(() => setError(null), [])

  return {
    history,
    isLoading,
    error,
    dismissError,
    loadFailed,
    fetchHistory,
    clearHistory,
    deleteItem,
    togglePin,
    pasteItem,
  }
}
