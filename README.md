# gnome-osk-ime-fixes

GNOME Shell 触屏虚拟键盘（OSK）与中文/CJK 输入法（IBus / Rime 等）交互问题修复与实验仓库，用于在本地平板环境验证后再整理提交至 GNOME Shell 上游。

Fixes and experiments for GNOME Shell On-Screen Keyboard (OSK) + CJK/IME (IBus, `ibus-rime`, `ibus-libpinyin`, etc.) issues on Linux tablets, staged here before submitting upstream merge requests.

---

## 1. OSK 候选词条弹出导致按键区缩小抖动（Fixed in v0.1.0）

### 现象 / Symptom
在 GNOME Wayland 触屏环境下使用中文 IBus 输入法（如 `ibus-rime`、`ibus-libpinyin`）打字时，每输入第一个字母、上方候选词条出现中文候选词后，下方按键网格会明显缩小一圈；选词上屏后键盘又弹回原高度，导致触屏输入时按键位置来回跳动。

### 根因 / Root Cause
在 GNOME Shell 默认主题（`data/theme/gnome-shell-sass/widgets/_keyboard.scss`）中：
- `.word-suggestions` 在空闲无候选词时仅设置了 `min-height: 17pt`（约 23 px）；
- 当 IBus 推送中文候选词后，内部渲染的 `StButton`（`font-size: 1.182em` + `padding: 6px 18px`）实际高度显著大于 `17pt`；
- 由于 `#keyboard` 总高度固定，`.word-suggestions` 增高的部分直接挤占了下方 `.key-container` 按键区的高度。

### 上游目标 / Upstream Target
- `GNOME/gnome-shell`: `data/theme/gnome-shell-sass/widgets/_keyboard.scss`

---

## 2. 上滑召出键盘后输入第二个字母失控转大写（Fixed in v0.2.0）

### 现象 / Symptom
在支持 `AUTO_CAPITALIZATION` / `TITLECASE` 的空输入框中（尤其是从屏幕底部上滑召出 OSK 时），使用中文 IBus 输入法（如 `ibus-rime`）打拼音时，在输入第一个字母之后，键盘会不可控地自动切回大写（Shift），导致后续字母变成大写（在 Rime 中直接误触发英文输入模式）。

### 根因 / Root Cause (`js/ui/keyboard.js:1328-1362`)
1. **信号泄漏（Signal Leak）**：在 `Keyboard._updateLevelFromHints()` 中监听 `Main.inputMethod` 的 `surrounding-text-set` 信号时，当 `!text || cursor === 0`（空缓冲区）直接执行了 `this._setActiveLevel('shift'); return;`，**跳过了末尾的 `Main.inputMethod.disconnect(this._surroundingTextId)`**，导致监听器永久泄漏。
2. **Preedit 未计入 `surrounding-text`**：中文拼音在选词上屏前处于 Preedit 预编辑态，输入框内已提交文本仍为空（`cursor === 0`）。每次按键后应用/IBus 刷新 `surrounding-text-set` 时，泄漏的监听器都会再次触发 `this._setActiveLevel('shift')`，强行把键盘切回大写。
3. **未区分 IBus CJK 输入源**：中文拼音输入不应触发西文句首自动大写。

### 修复 / Fix (`extensions/osk-stable-height@local/extension.js`)
- 在 `surrounding-text-set` 回调入口即断开并清零 `this._surroundingTextId`，彻底修复空缓冲区早退导致的信号泄漏；
- 当当前输入源为 IBus 引擎（`INPUT_SOURCE_TYPE_IBUS`）或候选词条可见时，跳过 `AUTO_CAPITALIZATION` / `TITLECASE` 自动切 Shift（保留手动 Shift / CapsLock 与英文布局的正常自动大写）。

### 上游目标 / Upstream Target
- `GNOME/gnome-shell`: `js/ui/keyboard.js` (`Keyboard._updateLevelFromHints`)

---

## 3. Chromium / Electron（< 160）应用在 Wayland 下点击输入框不自动弹出 OSK（Fixed in v0.3.0）

### 现象 / Symptom
在 GNOME Wayland 触屏环境下，使用基于 Chromium 129–159 的 Electron 应用（如 Antigravity `v2.42.0` / Electron `44.9.1` / Chromium `152`、VS Code 等），即使已开启 `--ozone-platform-hint=auto --enable-wayland-ime --wayland-text-input-version=3`，点击输入框仍不会自动弹出屏幕键盘，只能手动从屏幕底部上滑召出。

### 根因 / Root Cause
- **上游 Chromium Bug [crbug/40251726](https://issues.chromium.org/issues/40251726)**（直至 Chromium `160.0.8183.0` 提交 `70781c5` 才修复）：
  - 在 `text-input-v3` v1 协议下，Mutter 仅在客户端对已启用的 text-input **再次发送 `enable()`** 时才触发 `input-panel-state = ON` 弹出屏幕键盘；
  - Chromium 129–159 的 `WaylandInputMethodContext::DisplayVirtualKeyboard()` 在 `text-input-v3` 下为空实现，仅在聚焦时发送一次 `enable()`（触发 `Main.inputMethod` 的 `focus-in`），不会触发 `input-panel-state = ON`。

### 修复 / Fix (`extensions/osk-stable-height@local/extension.js`)
- 监听 `IBusManager.getIBusManager()` 的 `focus-in` / `focus-out`（结合 `Main.inputMethod.currentFocus`）；
- 收到 `focus-in` 后延迟 `80ms`（不干扰 GTK / Firefox 正常走 `input-panel-state`），若焦点仍在输入框内、当前处于触屏模式（`Main.keyboard.keyboardActor` 非空，键鼠模式不触发）、不在 Overview 且键盘未显示，则自动调用 `Main.keyboard.open(Main.layoutManager.focusIndex)`；
- 应用端仍需传入 `--ozone-platform-hint=auto --enable-wayland-ime --wayland-text-input-version=3` 以启用 Wayland `text-input-v3`；
- 支持按窗口 `WM_CLASS` 排除自动弹键盘（`v0.3.2` 默认在 `AUTO_OPEN_EXCLUDED_WM_CLASSES` 中排除 `com.microsoft.VSCode` / `code`，避免 VS Code 点代码时误弹键盘，仍保留手动从底部上滑召出）。

---

## 安装 / Install
```bash
./install.sh
```
Wayland 会话下首次安装或更新 `extension.js` 后需注销并重新登录生效。如需关闭：
```bash
gnome-extensions disable osk-stable-height@local
```
