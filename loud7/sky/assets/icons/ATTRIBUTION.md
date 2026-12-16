# 图标来源与许可

图标来自 **Tabler Icons v3.48.0**，MIT License，Copyright (c) 2020-2026 Pawel Kuna。
来源：https://github.com/tabler/tabler-icons

| 文件 | 原始 | base64 后|
|---|---|---|
| `sunrise.svg` | 293B | 392B |
| `sunset.svg` | 292B | 392B |
| `moon-stars.svg` | 356B | 476B |
| `sun.svg` | 302B | 404B |
| `moon.svg` | 249B | 332B |
| `sun-low.svg` | 417B | 556B |

## 使用约束

- 小程序 `<image>` 不支持 SVG 文件，故只能以`data:image/svg+xml;base64,` 形式
  内联进 WXSS/JS 字符串。每个图标 base64 后约 400-500B。
- SVG 内 `stroke="currentColor"` 需在 WXSS 中用 `background-image` 才会失效，
  因此内联版本已把 currentColor 替换为模块主色，避免颜色错乱。
- 升级 Tabler 版本时重新执行 `node tests/sky/build_icons.js`，勿手工改 SVG。
