import { useCallback, forwardRef, useRef } from 'react'
import { clsx } from 'clsx'
import { Pin, X, Image as ImageIcon, Type } from 'lucide-react'
import type { ClipboardItem } from '../../types/clipboard'
import { getCardBackgroundStyle, getTertiaryBackgroundStyle } from '../../utils/themeUtils'
import { useSmartActions } from '../../hooks/useSmartActions'
import { HistorySmartActions } from '../HistorySmartActions'
import { TextContent, ImageContent, Timestamp } from './_HistoryItemContent'
import { getIconSize, getIconContainerClasses, itemActionClasses } from './_HistoryItemUtils'

interface HistoryItemProps {
  item: ClipboardItem
  onPaste: (id: string) => void
  onDelete: (id: string) => void
  onTogglePin: (id: string) => void
  onFocus?: () => void
  isFocused?: boolean
  isDark: boolean
  secondaryOpacity: number
  isCompact?: boolean
  // Feature flags passed from parent
  enableSmartActions: boolean
  enableUiPolish: boolean
}

export const HistoryItem = forwardRef<HTMLDivElement, HistoryItemProps>(function HistoryItem(
  {
    item,
    onPaste,
    onDelete,
    onTogglePin,
    onFocus,
    isFocused = false,
    isDark,
    secondaryOpacity,
    isCompact = false,
    enableSmartActions,
    enableUiPolish,
  },
  ref
) {
  const internalRef = useRef<HTMLDivElement | null>(null)
  const actionsRef = useRef<HTMLDivElement>(null)

  // Normalize forwarded ref and keep a local ref so we can safely call focus()
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      internalRef.current = el
      if (!ref) return
      if (typeof ref === 'function') {
        try {
          ref(el)
        } catch (err) {
          console.warn('Error in HistoryItem callback ref:', err)
        }
      } else {
        ;(ref as React.MutableRefObject<HTMLDivElement | null>).current = el
      }
    },
    [ref]
  )
  const isText = item.content.type === 'Text' || item.content.type === 'RichText'

  // Use compact mode only if enabled by flag
  const effectiveCompact = enableUiPolish ? isCompact : false
  const iconSize = getIconSize(effectiveCompact)
  const iconContainerClasses = getIconContainerClasses(effectiveCompact)

  // Smart Actions Hook
  const { colorPreview, linkAction, emailAction, handleSmartAction } = useSmartActions(
    item,
    enableSmartActions
  )

  const handlePaste = useCallback(() => onPaste(item.id), [item.id, onPaste])
  const handleDelete = useCallback(() => onDelete(item.id), [item.id, onDelete])
  const handleTogglePin = useCallback(() => onTogglePin(item.id), [item.id, onTogglePin])

  // Prevent buttons from taking focus on pointer down (covers mouse/touch/pen)
  const handlePointerDownPreventDefault = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
  }, [])

  const handleItemKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handlePaste()
    } else if (e.key === 'Delete') {
      e.preventDefault()
      handleDelete()
    } else if (e.ctrlKey && e.key.toLowerCase() === 'p') {
      e.preventDefault()
      handleTogglePin()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      actionsRef.current?.querySelector('button')?.focus()
    }
  }

  // Left/Right move through the actions. Up/Down hand focus back to the item and
  // let the list's own handler move from there.
  const handleActionsKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      internalRef.current?.focus()
      return
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const buttons = Array.from(actionsRef.current?.querySelectorAll('button') ?? [])
    const current = buttons.indexOf(e.target as HTMLButtonElement)
    const next = current + (e.key === 'ArrowRight' ? 1 : -1)
    if (next < 0) internalRef.current?.focus()
    else buttons[next]?.focus()
  }

  const iconColor = isDark ? 'text-win11-text-secondary' : 'text-win11Light-text-secondary'

  return (
    <div role="listitem" className="group relative">
      <div
        ref={setRefs}
        className={clsx(
          'rounded-win11 cursor-pointer border',
          effectiveCompact ? 'p-2' : 'p-3',
          'transition-colors duration-150 ease-out focus:outline-none',
          isDark ? 'border-win11-border-subtle' : 'border-win11Light-border',
          isDark ? 'group-hover:bg-win11-bg-card-hover' : 'group-hover:bg-win11Light-bg-card-hover',
          // Driven by state, not :focus-visible, which is not set when the popup
          // reopens or while typing in the search field.
          isFocused
            ? [
                'ring-2 ring-win11-bg-accent',
                isDark ? 'bg-win11-bg-card-hover' : 'bg-win11Light-bg-card-hover',
              ]
            : 'bg-(--card-bg)'
        )}
        onClick={handlePaste}
        onFocus={onFocus}
        onKeyDown={handleItemKeyDown}
        role="button"
        aria-keyshortcuts="Delete Control+P"
        tabIndex={isFocused ? 0 : -1}
        style={
          {
            '--card-bg': getCardBackgroundStyle(isDark, secondaryOpacity).backgroundColor,
          } as React.CSSProperties
        }
      >
        <div className="flex items-start gap-3">
          {/* Content type indicator */}
          <div
            className={clsx(iconContainerClasses, colorPreview && 'shadow-sm')}
            style={
              colorPreview && colorPreview.data
                ? { backgroundColor: colorPreview.data }
                : getTertiaryBackgroundStyle(isDark, secondaryOpacity)
            }
            title={colorPreview ? `Color: ${colorPreview.data}` : undefined}
          >
            {colorPreview ? null : isText ? (
              <Type className={clsx(iconSize, iconColor)} aria-hidden="true" />
            ) : (
              <ImageIcon className={clsx(iconSize, iconColor)} aria-hidden="true" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <TextContent item={item} isDark={isDark} effectiveCompact={effectiveCompact} />
            <ImageContent item={item} isDark={isDark} effectiveCompact={effectiveCompact} />
            <Timestamp show={!effectiveCompact} isDark={isDark} timestamp={item.timestamp} />
          </div>
        </div>
      </div>

      {/* Actions, laid over the item so that showing them does not reflow its text */}
      <div
        ref={actionsRef}
        role="group"
        aria-label="Item actions"
        onKeyDown={handleActionsKeyDown}
        className={clsx(
          'absolute right-1.5 bottom-1.5 flex items-center rounded-md',
          'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
          // Invisible buttons must not catch a tap meant for the item
          'pointer-events-none group-hover:pointer-events-auto group-focus-within:pointer-events-auto',
          isDark ? 'bg-win11-bg-card-hover' : 'bg-win11Light-bg-card-hover',
          // Fade out one-line text that runs under the buttons
          effectiveCompact && [
            'before:absolute before:inset-y-0 before:right-full before:w-6',
            'before:bg-linear-to-r before:from-transparent',
            isDark ? 'before:to-win11-bg-card-hover' : 'before:to-win11Light-bg-card-hover',
          ]
        )}
      >
        <HistorySmartActions
          linkAction={linkAction}
          emailAction={emailAction}
          isDark={isDark}
          onActionClick={handleSmartAction}
        />

        <button
          onPointerDown={handlePointerDownPreventDefault}
          onClick={handleTogglePin}
          className={clsx(
            itemActionClasses(isDark),
            item.pinned && (isDark ? 'text-win11-text-primary' : 'text-win11Light-text-primary')
          )}
          title={item.pinned ? 'Unpin (Ctrl+P)' : 'Pin (Ctrl+P)'}
          aria-label={item.pinned ? 'Unpin' : 'Pin'}
          tabIndex={-1}
        >
          <Pin className="w-4 h-4" fill={item.pinned ? 'currentColor' : 'none'} />
        </button>

        <button
          onPointerDown={handlePointerDownPreventDefault}
          onClick={handleDelete}
          className={clsx(itemActionClasses(isDark), 'hover:text-win11-error')}
          title="Delete (Del)"
          aria-label="Delete"
          tabIndex={-1}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Pinned badge */}
      {item.pinned && (
        <div className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-win11-bg-accent" />
      )}
    </div>
  )
})
