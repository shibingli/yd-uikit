# @yd-uikit/icons

YD-UIKit 的离线 Iconify 图标子集与渲染核心。图标在构建期从 Lucide 子集化并随包发布，运行时不存在网络请求。

当前发布版本：`0.6.0`（218 个图标、13 个别名）。

## 安装

```bash
pnpm add @yd-uikit/icons
```

## 使用

```ts
import {
  hasYdIcon,
  normalizeYdIconName,
  resolveYdIcon,
  ydIconAliases,
  ydIconNames,
} from '@yd-uikit/icons'

if (hasYdIcon('search')) {
  const icon = resolveYdIcon('search')
  // icon.body 为离线 SVG 路径，可直接渲染
}
```

- 仅包含精选 Lucide 图标，不访问 `api.iconify.design` 或任何 CDN。
- 新增图标需修改 `packages/icons/scripts/icon-manifest.mjs`，重新构建并提交子集。
- Vue/React 应用通常直接使用 `@yd-uikit/vue` / `@yd-uikit/react` 的图标组件；本包供框架无关场景与工具链使用。

图标清单与离线门禁：[README · 图标与离线资产](https://github.com/shibingli/yd-uikit#图标与离线资产)

## 许可证

Apache License 2.0；Lucide 图标遵循其 ISC 许可证，详见包内 `THIRD-PARTY-NOTICES.md`。
