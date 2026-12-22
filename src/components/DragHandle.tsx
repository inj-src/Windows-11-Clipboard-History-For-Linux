import { getCurrentWindow } from '@tauri-apps/api/window'
import { X } from 'lucide-react'
import { clsx } from 'clsx'

interface DragHandleProps {
  isDark: boolean
}

export function DragHandle({ isDark }: DragHandleProps) {
  const appWindow = getCurrentWindow()

  const handleMouseDown = async (e: React.MouseEvent) => {
    if (e.button !== 0) return
    try {
      await appWindow.startDragging()
    } catch (error) {
      console.warn('Window dragging not available:', error)
    }
  }

  const handleClose = (e: React.MouseEvent) => {
    e.stopPropagation()
    appWindow.hide()
  }

  return (
    <div
      data-tauri-drag-region
      className="relative w-full flex justify-center pt-2 pb-1 cursor-grab active:cursor-grabbing select-none"
      onMouseDown={handleMouseDown}
    >
      <div
        data-tauri-drag-region
        className={clsx(
          'w-10 h-1 rounded-full pointer-events-none',
          isDark ? 'bg-white/20' : 'bg-black/20'
        )}
      />

      <button
        onClick={handleClose}
        onMouseDown={(e) => e.stopPropagation()}
        className={clsx(
          'absolute right-3 top-5 p-1.5 rounded-md cursor-pointer z-10',
          isDark
            ? 'text-win11-text-tertiary hover:text-win11-text-primary'
            : 'text-win11Light-text-secondary hover:text-win11Light-text-primary'
        )}
        title="Close"
        aria-label="Close"
        tabIndex={-1}
      >
        <X className="w-5 h-5" />
      </button>
    </div>
  )
}
