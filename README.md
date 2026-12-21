# gnome-osk-ime-fixes

GNOME Shell 触屏虚拟键盘（OSK）与中文/CJK 输入法（IBus / Rime 等）交互问题修复与实验仓库，用于在本地平板环境验证后再整理提交至 GNOME Shell 上游。

Fixes and experiments for GNOME Shell On-Screen Keyboard (OSK) + CJK/IME (IBus, `ibus-rime`, `ibus-libpinyin`, etc.) issues on Linux tablets, staged here before submitting upstream merge requests.

---

## 1. OSK 候选词条弹出导致按键区缩小抖动（Fixed）

### 现象 / Symptom
在 GNOME Wayland 触屏环境下使用中文 IBus 输入法（如 `ibus-rime`、`ibus-libpinyin`）打字时，每输入第一个字母、上方候选词条出现中文候选词后，下方按键网格会明显缩小一圈；选词上屏后键盘又弹回原高度，导致触屏输入时按键位置来回跳动。

### 根因 / Root Cause
在 GNOME Shell 默认主题（`data/theme/gnome-shell-sass/widgets/_keyboard.scss`）中：
- `.word-suggestions` 在空闲无候选词时仅设置了 `min-height: 17pt`（约 23 px）；
- 当 IBus 推送中文候选词后，内部渲染的 `StButton`（`font-size: 1.182em` + `padding: 6px 18px`）实际高度显著大于 `17pt`；
- 由于 `#keyboard` 总高度固定，`.word-suggestions` 增高的部分直接挤占了下方 `.key-container` 按键区的高度。

### 当前方案 / Current Extension (`extensions/osk-stable-height@local`)
通过用户级 GNOME Shell 扩展覆盖 `.word-suggestions` 与 `.word-suggestions StButton` 样式，使空白候选条与显示中文候选词时的高度保持一致，消除按键区缩放抖动（已于 Ubuntu 26.04 / GNOME Shell 50.1 + OnePlus Pad 2 Pro 实测验证）：

```css
.word-suggestions {
  min-height: 2.6em !important;
  padding: 6px 12px !important;
}

.word-suggestions StButton {
  padding: 4px 16px !important;
  margin: 0 3px !important;
}
```

### 安装 / Install
```bash
./install.sh
```
Wayland 会话下首次安装后需注销并重新登录生效。如需关闭：
```bash
gnome-extensions disable osk-stable-height@local
```

### 上游提交方向 / Upstream Target
- 上游仓库：`GNOME/gnome-shell`
- 目标样式文件：`data/theme/gnome-shell-sass/widgets/_keyboard.scss`（`.word-suggestions` 的 `min-height` 与按钮垂直 padding 应保证空态与含 CJK 候选按钮态高度一致，避免布局重排）。
