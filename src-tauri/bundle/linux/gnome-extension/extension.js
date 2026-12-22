import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js'

// The settings and setup windows have other titles, and stay in the dock.
const WM_CLASS = 'win11-clipboard-history-bin'
const POPUP_TITLE = 'Clipboard History'

const isPopup = (window) => window.get_wm_class() === WM_CLASS && window.get_title() === POPUP_TITLE

// Wayland apps cannot ask to be left out of the window list, so GNOME Shell has
// to do it for them.
export default class ClipboardPopupExtension extends Extension {
  enable() {
    global.display.connectObject('window-created', (_display, window) => this._watch(window), this)
    global.get_window_actors().forEach((actor) => this._watch(actor.meta_window))
  }

  disable() {
    global.display.disconnectObject(this)
    for (const actor of global.get_window_actors()) {
      actor.meta_window.disconnectObject(this)
      if (isPopup(actor.meta_window)) actor.meta_window.show_in_window_list()
    }
  }

  // A window can be created before the app has set its title and class
  _watch(window) {
    const update = () => {
      if (!isPopup(window)) return
      window.disconnectObject(this)
      window.hide_from_window_list()
    }
    window.connectObject('notify::title', update, 'notify::wm-class', update, this)
    update()
  }
}
