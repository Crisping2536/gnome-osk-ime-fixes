import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as IBusManager from 'resource:///org/gnome/shell/misc/ibusManager.js';
import {Keyboard} from 'resource:///org/gnome/shell/ui/keyboard.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as InputSourceManager from 'resource:///org/gnome/shell/ui/status/keyboard.js';

const AUTO_OPEN_DELAY_MS = 80;
const AUTO_OPEN_EXCLUDED_WM_CLASSES = new Set([
    'code',
    'com.microsoft.vscode',
    'code-url-handler',
]);

function isAutoOpenSuppressed() {
    const win = global.display?.focus_window;
    if (!win)
        return false;
    const wmClass = (win.get_wm_class?.() ?? '').toLowerCase();
    const wmInstance = (win.get_wm_class_instance?.() ?? '').toLowerCase();
    return AUTO_OPEN_EXCLUDED_WM_CLASSES.has(wmClass) ||
        AUTO_OPEN_EXCLUDED_WM_CLASSES.has(wmInstance);
}

export default class OskStableHeightExtension extends Extension {
    enable() {
        this._origUpdateLevelFromHints = Keyboard.prototype._updateLevelFromHints;
        this._origOnKeyboardStateChanged = Keyboard.prototype._onKeyboardStateChanged;
        this._autoOpenId = 0;

        // Clean up any already-leaked surrounding-text-set listener on an active OSK instance
        const activeKeyboard = Main.keyboard?._keyboard;
        if (activeKeyboard?._surroundingTextId) {
            try {
                Main.inputMethod.disconnect(activeKeyboard._surroundingTextId);
            } catch (_e) {
                // Ignore if already disconnected
            }
            activeKeyboard._surroundingTextId = 0;
        }

        // Suppress automatic OSK popups (input-panel-state = ON) for excluded apps like VS Code,
        // while still allowing manual bottom-edge swipe-up (gestureActivate) and closing (OFF).
        const origOnKeyboardStateChanged = this._origOnKeyboardStateChanged;
        Keyboard.prototype._onKeyboardStateChanged = function (controller, state) {
            if (state === Clutter.InputPanelState.ON && isAutoOpenSuppressed())
                return;
            return origOnKeyboardStateChanged.call(this, controller, state);
        };

        // Fallback auto-open on Wayland text-input focus-in for Chromium 129-159 / Electron <160
        // (crbug/40251726: DisplayVirtualKeyboard() is a no-op under text-input-v3 until Chromium 160,
        // so Mutter receives enable/focus-in but never gets the second enable needed for input-panel-state=ON).
        this._ibusManager = IBusManager.getIBusManager();
        this._focusInId = this._ibusManager.connect('focus-in', () => {
            this._cancelAutoOpen();
            if (isAutoOpenSuppressed())
                return;
            this._autoOpenId = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, AUTO_OPEN_DELAY_MS, () => {
                this._autoOpenId = 0;
                if (isAutoOpenSuppressed())
                    return;
                if (!Main.inputMethod?.currentFocus)
                    return;
                if (!Main.keyboard?.keyboardActor || Main.keyboard.visible)
                    return;
                if (Main.overview?.visible)
                    return;
                Main.keyboard.open(Main.layoutManager.focusIndex);
            });
        });

        this._focusOutId = this._ibusManager.connect('focus-out', () => {
            this._cancelAutoOpen();
        });

        Keyboard.prototype._updateLevelFromHints = function (userInputHappened) {
            if (this._latched)
                return;

            if ((this._contentHint & Clutter.InputContentHintFlags.LOWERCASE) !== 0) {
                this._setActiveLevel('default');
                return;
            }

            if (!this._layers?.['shift'])
                return;

            if ((this._contentHint & Clutter.InputContentHintFlags.UPPERCASE) !== 0) {
                this._setActiveLevel('shift');
                return;
            }

            // Skip AUTO_CAPITALIZATION / TITLECASE when using an IBus IME (e.g. Rime/Pinyin)
            // or while preedit suggestions are visible, so uppercase letters never hijack Pinyin.
            const currentSource = InputSourceManager.getInputSourceManager()?.currentSource;
            const isIbusIme = currentSource?.type === InputSourceManager.INPUT_SOURCE_TYPE_IBUS;
            const hasActiveSuggestions = Boolean(this._suggestions?.visible);

            if (!isIbusIme && !hasActiveSuggestions &&
                (this._contentHint &
                 (Clutter.InputContentHintFlags.AUTO_CAPITALIZATION |
                  Clutter.InputContentHintFlags.TITLECASE)) !== 0) {
                if (this._surroundingTextId)
                    return;

                this._surroundingTextId =
                    Main.inputMethod.connect('surrounding-text-set', () => {
                        const id = this._surroundingTextId;
                        this._surroundingTextId = 0;
                        if (id)
                            Main.inputMethod.disconnect(id);

                        const [text, cursor] = Main.inputMethod.getSurroundingText();
                        if (!text || cursor === 0) {
                            this._setActiveLevel('shift');
                            return;
                        }

                        const beforeCursor = GLib.utf8_substring(text, 0, cursor);
                        if ((this._contentHint & Clutter.InputContentHintFlags.TITLECASE) !== 0) {
                            if (beforeCursor.charAt(beforeCursor.length - 1) === ' ')
                                this._setActiveLevel('shift');
                            else
                                this._setActiveLevel('default');
                        } else if ((this._contentHint & Clutter.InputContentHintFlags.AUTO_CAPITALIZATION) !== 0) {
                            if (beforeCursor.charAt(beforeCursor.trimEnd().length - 1) === '.')
                                this._setActiveLevel('shift');
                            else
                                this._setActiveLevel('default');
                        }
                    });
                Main.inputMethod.request_surrounding();
                return;
            }

            // Clean up any stale surrounding-text-set listener if we switched into IBus IME
            if (this._surroundingTextId) {
                Main.inputMethod.disconnect(this._surroundingTextId);
                this._surroundingTextId = 0;
            }

            if (userInputHappened && this._currentPage === this._layers['shift'])
                this._setActiveLevel('default');
        };
    }

    _cancelAutoOpen() {
        if (this._autoOpenId) {
            GLib.source_remove(this._autoOpenId);
            this._autoOpenId = 0;
        }
    }

    disable() {
        this._cancelAutoOpen();

        if (this._ibusManager) {
            if (this._focusInId) {
                this._ibusManager.disconnect(this._focusInId);
                this._focusInId = 0;
            }
            if (this._focusOutId) {
                this._ibusManager.disconnect(this._focusOutId);
                this._focusOutId = 0;
            }
            this._ibusManager = null;
        }

        if (this._origOnKeyboardStateChanged) {
            Keyboard.prototype._onKeyboardStateChanged = this._origOnKeyboardStateChanged;
            this._origOnKeyboardStateChanged = null;
        }

        if (this._origUpdateLevelFromHints) {
            Keyboard.prototype._updateLevelFromHints = this._origUpdateLevelFromHints;
            this._origUpdateLevelFromHints = null;
        }
    }
}
