import { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { listen } from '@tauri-apps/api/event'
import { clsx } from 'clsx'
import { Pin, History, ChevronDown } from 'lucide-react'

import type { ClipboardItem, UserSettings } from '../types/clipboard'
import type { TabBarRef } from './TabBar'
import { Header } from './Header'
import { SearchBar } from './common/SearchBar'
import { EmptyState } from './EmptyState'
import { HistoryItem } from './HistoryItem'
import { useHistoryKeyboardNavigation } from '../hooks/useHistoryKeyboardNavigation'

export function ClipboardTab(props: {
  history: ClipboardItem[]
  isLoading: boolean
  loadFailed: boolean
  onRetry: () => Promise<void>
  isDark: boolean
  tertiaryOpacity: number
  secondaryOpacity: number
  clearHistory: () => void
  deleteItem: (id: string) => void
  togglePin: (id: string) => void
  onPaste: (id: string) => void
  settings: UserSettings
  tabBarRef: React.RefObject<TabBarRef | null>
}) {
  const {
    history,
    isLoading,
    loadFailed,
    onRetry,
    isDark,
    tertiaryOpacity,
    secondaryOpacity,
    clearHistory,
    deleteItem,
    togglePin,
    onPaste,
    settings,
    tabBarRef,
  } = props

  const [searchQuery, setSearchQuery] = useState('')
  const [isRegexMode, setIsRegexMode] = useState(false)

  const [isCompact, setIsCompact] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('clipboard-history-compact-mode') === 'true'
    }
    return false
  })

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('clipboard-history-compact-mode', String(isCompact))
    }
  }, [isCompact])
  const [isSearchVisible, setIsSearchVisible] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const [focusedIndex, setFocusedIndex] = useState(0)
  const [isRetrying, setIsRetrying] = useState(false)

  // Refs
  const historyItemRefs = useRef<(HTMLDivElement | null)[]>([])
  // Item to focus once a delete or pin has changed the list
  const pendingFocusRef = useRef<{ id: string; index: number } | null>(null)

  // Pinned section collapsible state (persisted)
  const [pinnedExpanded, setPinnedExpanded] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('clipboard-pinned-expanded')
      return stored !== null ? stored === 'true' : true
    }
    return true
  })

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('clipboard-pinned-expanded', String(pinnedExpanded))
    }
  }, [pinnedExpanded])

  // Check if a key is a printable character that should trigger search
  const isPrintableKey = useCallback((e: KeyboardEvent): boolean => {
    // Skip if any modifier key is pressed (except Shift for uppercase/symbols)
    if (e.ctrlKey || e.altKey || e.metaKey) return false

    // Skip special keys that are handled elsewhere
    const specialKeys = [
      'Tab',
      'Enter',
      'Escape',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
      'PageUp',
      'PageDown',
      'Delete',
      'Backspace',
      'F1',
      'F2',
      'F3',
      'F4',
      'F5',
      'F6',
      'F7',
      'F8',
      'F9',
      'F10',
      'F11',
      'F12',
      'CapsLock',
      'NumLock',
      'ScrollLock',
      'Pause',
      'Insert',
      'PrintScreen',
      'ContextMenu',
      'Shift',
      'Control',
      'Alt',
      'Meta',
    ]
    if (specialKeys.includes(e.key)) return false

    // Space activates whatever has the focus
    return e.key.length === 1 && e.key !== ' '
  }, [])

  // Toggle search visibility with Ctrl+F or start typing to filter
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const activeElement = document.activeElement

      // Global shortcuts that should work regardless of focus
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setIsSearchVisible((prev) => {
          const newValue = !prev
          if (!newValue) {
            // Clear search when hiding
            setSearchQuery('')
          }
          return newValue
        })
        return
      }

      // Skip if focus is on an input or tab (those have their own handlers)
      if (activeElement?.tagName === 'INPUT' || activeElement?.tagName === 'TEXTAREA') return
      if (activeElement?.getAttribute('role') === 'tab') return

      // Instant filtering: start typing to activate search
      if (isPrintableKey(e)) {
        e.preventDefault()
        if (!isSearchVisible) {
          setIsSearchVisible(true)
          setSearchQuery(e.key)
        } else {
          setSearchQuery((prev) => prev + e.key)
          searchInputRef.current?.focus()
        }
      }
    },
    [isSearchVisible, isPrintableKey, searchInputRef]
  )

  // Listen for Ctrl+F keybinding
  useEffect(() => {
    globalThis.addEventListener('keydown', handleKeyDown)
    return () => globalThis.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  const closeSearch = useCallback(() => {
    setIsSearchVisible(false)
    setSearchQuery('')
    setTimeout(() => historyItemRefs.current[0]?.focus(), 0)
  }, [])

  // Escape closes the search first, and the popup only when there is none. This
  // listens in the capture phase to run before the popup's own Escape handler.
  useEffect(() => {
    if (!isSearchVisible) return
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      closeSearch()
    }
    globalThis.addEventListener('keydown', handleEscape, true)
    return () => globalThis.removeEventListener('keydown', handleEscape, true)
  }, [isSearchVisible, closeSearch])

  // Focus search input when it becomes visible
  useEffect(() => {
    if (isSearchVisible && searchInputRef.current) {
      searchInputRef.current.focus()
    }
  }, [isSearchVisible])

  // Reset search when window is shown (reopened)
  useEffect(() => {
    const resetSearch = () => {
      setIsSearchVisible(false)
      setSearchQuery('')
    }
    const unlistenWindowShown = listen('window-shown', resetSearch)
    return () => {
      unlistenWindowShown.then((u) => u())
    }
  }, [])

  const regex = useMemo(() => {
    if (!isRegexMode) return null
    try {
      return new RegExp(searchQuery, 'i')
    } catch {
      return null
    }
  }, [searchQuery, isRegexMode])
  const isRegexInvalid = isRegexMode && !regex

  // Filter history by search query
  const filteredHistory = useMemo(() => {
    if (!searchQuery) return history
    if (isRegexInvalid) return []

    return history.filter((item) => {
      let searchableText = ''
      if (item.content.type === 'Text') {
        searchableText = item.content.data
      } else if (item.content.type === 'RichText') {
        searchableText = item.content.data.plain
      } else {
        return false
      }

      return regex
        ? regex.test(searchableText)
        : searchableText.toLowerCase().includes(searchQuery.toLowerCase())
    })
  }, [history, searchQuery, regex, isRegexInvalid])

  // Split into pinned / unpinned sections
  const pinnedItems = useMemo(() => filteredHistory.filter((i) => i.pinned), [filteredHistory])
  const unpinnedItems = useMemo(() => filteredHistory.filter((i) => !i.pinned), [filteredHistory])

  const showSections = !searchQuery && pinnedItems.length > 0

  // Items in the order they are shown, for keyboard navigation
  const visibleItems = useMemo(() => {
    if (!showSections) return filteredHistory
    return pinnedExpanded ? [...pinnedItems, ...unpinnedItems] : unpinnedItems
  }, [showSections, pinnedExpanded, filteredHistory, pinnedItems, unpinnedItems])

  // Keyboard navigation callbacks for section collapse/expand
  const onUpFromFirstItem = useCallback(() => {
    if (showSections && !pinnedExpanded) {
      setPinnedExpanded(true)
      const lastIdx = pinnedItems.length - 1
      setFocusedIndex(lastIdx)
      setTimeout(() => historyItemRefs.current[lastIdx]?.focus(), 0)
      return true
    }
    return false
  }, [showSections, pinnedExpanded, pinnedItems.length])

  const onLeftArrow = useCallback(() => {
    if (showSections && pinnedExpanded && focusedIndex < pinnedItems.length) {
      setPinnedExpanded(false)
      setFocusedIndex(0)
      setTimeout(() => historyItemRefs.current[0]?.focus(), 0)
    }
  }, [showSections, pinnedExpanded, focusedIndex, pinnedItems.length])

  // Keyboard navigation
  useHistoryKeyboardNavigation({
    activeTab: 'clipboard',
    itemsLength: visibleItems.length,
    focusedIndex,
    setFocusedIndex,
    historyItemRefs,
    tabBarRef,
    searchInputRef,
    onUpFromFirstItem,
    onLeftArrow,
  })

  // A new search starts at its first result
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFocusedIndex(0)
  }, [searchQuery, isRegexMode])

  // Keep the focus on the same item when the list changes around it, and on a
  // neighbour when the item itself was deleted.
  useEffect(() => {
    const clamp = (index: number) => Math.max(0, Math.min(index, visibleItems.length - 1))
    const pending = pendingFocusRef.current
    pendingFocusRef.current = null

    if (pending && document.activeElement !== searchInputRef.current) {
      const moved = visibleItems.findIndex((item) => item.id === pending.id)
      const target = clamp(moved >= 0 ? moved : pending.index)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFocusedIndex(target)
      historyItemRefs.current[target]?.focus()
      return
    }
    const active = document.activeElement
    const current = active ? historyItemRefs.current.findIndex((el) => el === active) : -1
    setFocusedIndex((index) => (current >= 0 ? current : clamp(index)))
  }, [visibleItems])

  const deleteAndRefocus = useCallback(
    (id: string) => {
      pendingFocusRef.current = { id, index: visibleItems.findIndex((item) => item.id === id) }
      deleteItem(id)
    },
    [deleteItem, visibleItems]
  )

  const togglePinAndRefocus = useCallback(
    (id: string) => {
      pendingFocusRef.current = { id, index: visibleItems.findIndex((item) => item.id === id) }
      togglePin(id)
    },
    [togglePin, visibleItems]
  )

  // Ref for stable access to filtered history in event listener
  const filteredHistoryRef = useRef(filteredHistory)
  useEffect(() => {
    filteredHistoryRef.current = filteredHistory
  }, [filteredHistory])

  useEffect(() => {
    const focusFirstItem = () => {
      setTimeout(() => {
        if (filteredHistoryRef.current.length > 0) {
          setFocusedIndex(0)
          historyItemRefs.current[0]?.focus()
        }
      }, 100)
    }
    // Opening the popup on this tab from another one mounts it after 'window-shown'.
    // Arrowing through the tab bar also mounts it, but must keep the focus there.
    if (document.activeElement?.getAttribute('role') !== 'tab') focusFirstItem()
    const unlistenWindowShown = listen('window-shown', focusFirstItem)
    return () => {
      unlistenWindowShown.then((u) => u())
    }
  }, [])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full select-none">
        <div className="w-6 h-6 border-2 border-win11-bg-accent border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (loadFailed) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center gap-4 h-full px-4 text-center text-sm select-none"
      >
        <p>Could not load the clipboard history.</p>
        <button
          autoFocus
          aria-disabled={isRetrying}
          onClick={async () => {
            if (isRetrying) return
            setIsRetrying(true)
            pendingFocusRef.current = { id: '', index: 0 }
            await onRetry()
            setIsRetrying(false)
          }}
          className="px-4 py-2 rounded-md font-medium bg-win11-bg-accent text-white hover:bg-win11-bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-win11-bg-accent focus-visible:ring-offset-2"
        >
          {isRetrying ? 'Trying again…' : 'Try again'}
        </button>
      </div>
    )
  }

  if (history.length === 0) {
    return <EmptyState isDark={isDark} />
  }

  const renderItem = (item: ClipboardItem, index: number) => (
    <HistoryItem
      key={item.id}
      ref={(el) => {
        historyItemRefs.current[index] = el
      }}
      item={item}
      isFocused={index === focusedIndex}
      onPaste={onPaste}
      onDelete={deleteAndRefocus}
      onTogglePin={togglePinAndRefocus}
      onFocus={() => setFocusedIndex(index)}
      isDark={isDark}
      secondaryOpacity={secondaryOpacity}
      isCompact={isCompact}
      enableSmartActions={settings.enable_smart_actions}
      enableUiPolish={settings.enable_ui_polish}
    />
  )

  return (
    <>
      <Header
        onClearHistory={clearHistory}
        itemCount={filteredHistory.length}
        isDark={isDark}
        tertiaryOpacity={tertiaryOpacity}
        isCompact={isCompact}
        onToggleCompact={() => setIsCompact(!isCompact)}
        showCompactToggle={settings.enable_ui_polish}
      />
      {isSearchVisible && (
        <div className="px-3 pb-2 pt-1">
          <SearchBar
            ref={searchInputRef}
            value={searchQuery}
            onChange={setSearchQuery}
            isDark={isDark}
            opacity={secondaryOpacity}
            placeholder="Search history..."
            isRegex={isRegexMode}
            onToggleRegex={() => setIsRegexMode(!isRegexMode)}
            onKeyDown={(e) => {
              const item = visibleItems[focusedIndex]
              if (e.key !== 'Enter' || !item) return
              e.preventDefault()
              onPaste(item.id)
            }}
            onClear={closeSearch}
          />
        </div>
      )}

      {filteredHistory.length === 0 ? (
        <p
          role="status"
          className={clsx(
            'p-8 text-center text-sm',
            isDark ? 'text-win11-text-secondary' : 'text-win11Light-text-secondary'
          )}
        >
          {isRegexInvalid ? 'Invalid regular expression' : 'No items found'}
        </p>
      ) : showSections ? (
        <div className="flex flex-col gap-2 p-3">
          <button
            onClick={() => {
              const willCollapse = pinnedExpanded
              setPinnedExpanded(!pinnedExpanded)
              if (willCollapse) {
                setFocusedIndex(0)
                setTimeout(() => historyItemRefs.current[0]?.focus(), 0)
              }
            }}
            className={clsx(
              'flex items-center gap-1.5 px-1 py-1 text-xs font-medium',
              'dark:text-win11-text-tertiary text-win11Light-text-tertiary',
              'hover:dark:text-win11-text-secondary hover:text-win11Light-text-secondary',
              'rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-win11-bg-accent'
            )}
            aria-expanded={pinnedExpanded}
          >
            <Pin size={12} aria-hidden="true" />
            <span>Pinned</span>
            <span className="ml-auto">{pinnedItems.length}</span>
            <ChevronDown
              size={12}
              aria-hidden="true"
              className={clsx('transition-transform duration-150', !pinnedExpanded && '-rotate-90')}
            />
          </button>
          {pinnedExpanded && (
            <div role="list" aria-label="Pinned" className="flex flex-col gap-2">
              {pinnedItems.map((item, offset) => renderItem(item, offset))}
            </div>
          )}
          {unpinnedItems.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-1 py-1 text-xs dark:text-win11-text-tertiary text-win11Light-text-tertiary">
                <History size={12} aria-hidden="true" />
                <span>Recent</span>
                <span className="ml-auto">{unpinnedItems.length}</span>
              </div>
              <div role="list" aria-label="Recent" className="flex flex-col gap-2">
                {unpinnedItems.map((item, offset) =>
                  // Collapsed pinned items are not part of the keyboard order
                  renderItem(item, pinnedExpanded ? pinnedItems.length + offset : offset)
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div role="list" aria-label="Clipboard history" className="flex flex-col gap-2 p-3">
          {visibleItems.map((item, index) => renderItem(item, index))}
        </div>
      )}
    </>
  )
}
