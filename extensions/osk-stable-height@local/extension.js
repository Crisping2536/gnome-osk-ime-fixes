import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Keyboard} from 'resource:///org/gnome/shell/ui/keyboard.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as InputSourceManager from 'resource:///org/gnome/shell/ui/status/keyboard.js';

export default class OskStableHeightExtension extends Extension {
    enable() {
        this._origUpdateLevelFromHints = Keyboard.prototype._updateLevelFromHints;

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

    disable() {
        if (this._origUpdateLevelFromHints) {
            Keyboard.prototype._updateLevelFromHints = this._origUpdateLevelFromHints;
            this._origUpdateLevelFromHints = null;
        }
    }
}
