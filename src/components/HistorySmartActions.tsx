import { ExternalLink, Mail } from 'lucide-react'
import type { SmartAction } from '../services/smartActionService'
import { itemActionClasses } from './HistoryItem/_HistoryItemUtils'

export function HistorySmartActions({
  linkAction,
  emailAction,
  isDark,
  onActionClick,
}: {
  linkAction?: SmartAction
  emailAction?: SmartAction
  isDark: boolean
  onActionClick: (e: React.MouseEvent, action: SmartAction) => void
}) {
  if (!linkAction && !emailAction) return null

  return (
    <>
      {linkAction && (
        <button
          onClick={(e) => onActionClick(e, linkAction)}
          className={itemActionClasses(isDark)}
          title="Open link"
          aria-label="Open link"
          tabIndex={-1}
        >
          <ExternalLink className="w-4 h-4" />
        </button>
      )}
      {emailAction && (
        <button
          onClick={(e) => onActionClick(e, emailAction)}
          className={itemActionClasses(isDark)}
          title="Write email"
          aria-label="Write email"
          tabIndex={-1}
        >
          <Mail className="w-4 h-4" />
        </button>
      )}
    </>
  )
}
