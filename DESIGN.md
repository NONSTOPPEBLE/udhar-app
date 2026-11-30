# Design System (DESIGN.md)

## Surface Layers
- Canvas: --bg-canvas (#0d0e14 dark / #eef2f7 light) with subtle ambient radial glows.
- Header: .app-header with light blur (blur(5px)) so underlying text stays faintly visible.
- Glass Cards: .glass-panel, .line-block, and .debt-line with backdrop blur and crisp borders.
- Solid Inputs: input, select, and textarea use solid --input-bg (#1a1f2c dark / #ffffff light) with no blur.
- Bottom Navigation: .bottom-nav uses a solid bar with a distinct dark active tab.

## Semantic Colors
- Incoming / Settled (--ok): green (#10b981 dark / #059669 light).
- Deducted / Owed (--owe): red (#ef4444 dark / #dc2626 light) for -INR amounts and pending dues.
