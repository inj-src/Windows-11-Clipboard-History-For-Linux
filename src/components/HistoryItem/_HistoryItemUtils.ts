import { clsx } from 'clsx'

export function getIconSize(effectiveCompact: boolean) {
  return effectiveCompact ? 'w-3 h-3' : 'w-4 h-4'
}

export function getIconContainerClasses(effectiveCompact: boolean) {
  return clsx(
    'flex-shrink-0 rounded-md flex items-center justify-center',
    effectiveCompact ? 'w-6 h-6' : 'w-8 h-8'
  )
}

/** Styles shared by the buttons laid over a history item */
export const itemActionClasses = (isDark: boolean) =>
  clsx(
    'p-1.5 rounded-md transition-colors',
    'focus:outline-none focus-visible:ring-2 focus-visible:ring-win11-bg-accent',
    isDark
      ? 'text-win11-text-secondary hover:bg-win11-border'
      : 'text-win11Light-text-secondary hover:bg-win11Light-bg-tertiary'
  )
