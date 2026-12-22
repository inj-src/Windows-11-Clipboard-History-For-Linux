import { useCallback, useEffect, useRef } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { listen } from '@tauri-apps/api/event'

interface PickerGrid {
  scrollToCell: (config: {
    rowIndex: number
    columnIndex: number
    rowAlign?: 'smart'
    columnAlign?: 'smart'
  }) => void
}

interface UsePickerKeyboardProps<T> {
  items: T[]
  query: string
  onQueryChange: (query: string) => void
  onSelect: (item: T) => void
  focusedIndex: number
  setFocusedIndex: (index: number) => void
  columnCount: number
  /** Element holding the cells, which carry their index in `dataAttributeName` */
  containerRef: RefObject<HTMLElement | null>
  dataAttributeName: string
  /** Set when the grid is virtualized */
  gridRef?: RefObject<PickerGrid | null>
  /** Whether the grid has been laid out */
  isReady: boolean
  /** Called before the focus moves into the grid */
  onEnterGrid?: () => void
}

/**
 * Keyboard behaviour shared by the emoji, kaomoji and symbol pickers: the first
 * cell is focused when the picker opens, typing anywhere searches, and Enter or
 * the arrows go from the search field to the results.
 */
export function usePickerKeyboard<T>({
  items,
  query,
  onQueryChange,
  onSelect,
  focusedIndex,
  setFocusedIndex,
  columnCount,
  containerRef,
  dataAttributeName,
  gridRef,
  isReady,
  onEnterGrid,
}: UsePickerKeyboardProps<T>) {
  const searchInputRef = useRef<HTMLInputElement>(null)
  const itemCount = items.length

  const focusCellAt = useCallback(
    (index: number) => {
      if (itemCount === 0) return
      const target = Math.min(index, itemCount - 1)

      // The grid is virtualized: a cell scrolled out of view is not in the DOM,
      // so scroll its row into view first or focus is silently lost.
      try {
        gridRef?.current?.scrollToCell({
          rowIndex: Math.floor(target / columnCount),
          columnIndex: target % columnCount,
          rowAlign: 'smart',
          columnAlign: 'smart',
        })
      } catch {
        // Grid not laid out yet; the cell lookup below falls back to search.
      }

      const focusCell = () => {
        const cell = containerRef.current?.querySelector<HTMLElement>(
          `[${dataAttributeName}="${target}"]`
        )
        cell?.focus()
        return Boolean(cell)
      }

      // Wait for virtualized grid cells to mount; if the cell never shows up,
      // keep keyboard focus inside the picker via the search input.
      requestAnimationFrame(() => {
        if (focusCell()) return
        setTimeout(() => {
          if (!focusCell()) searchInputRef.current?.focus()
        }, 50)
      })
    },
    [itemCount, columnCount, containerRef, dataAttributeName, gridRef]
  )

  // Focus the first cell once the grid is there, so the arrows work immediately.
  // Not while searching, when the search field owns the focus, and not while
  // arrowing through the tab bar or the categories.
  useEffect(() => {
    if (!isReady || itemCount === 0 || query) return
    if (document.activeElement?.closest('[role="tablist"], input')) return
    const timer = setTimeout(() => focusCellAt(0), 0)
    return () => clearTimeout(timer)
  }, [isReady, itemCount, query, focusCellAt])

  // Same when the popup is shown again (e.g. Super+. or after multi-insert)
  useEffect(() => {
    const unlisten = listen('window-shown', () => {
      setFocusedIndex(0)
      onEnterGrid?.()
      setTimeout(() => focusCellAt(0), 80)
    })
    return () => {
      unlisten.then((fn) => fn())
    }
  }, [focusCellAt, setFocusedIndex, onEnterGrid])

  // Typing a printable character outside the search field moves to it. Backspace
  // likewise edits the query from anywhere.
  const handleTypeAhead = useCallback(
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT') return

      // The grid handles this key itself except in its first row
      if (e.key === 'ArrowUp' && containerRef.current?.contains(target)) {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }

      let next: string
      if (e.key === 'Backspace' && query) next = query.slice(0, -1)
      else if (e.key.length === 1 && e.key !== ' ') next = query + e.key
      else return

      e.preventDefault()
      onQueryChange(next)
      searchInputRef.current?.focus()
    },
    [query, onQueryChange, containerRef]
  )

  // Enter inserts the highlighted item. Space types a space, since queries like
  // "thumbs up" contain them.
  const handleSearchKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (itemCount === 0) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        onEnterGrid?.()
        focusCellAt(focusedIndex)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const item = items[focusedIndex]
        if (item) onSelect(item)
      }
    },
    [items, itemCount, focusedIndex, focusCellAt, onSelect, onEnterGrid]
  )

  return { searchInputRef, handleTypeAhead, handleSearchKeyDown }
}
