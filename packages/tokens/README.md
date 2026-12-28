# @yd-uikit/tokens

YD-UIKit 的语义设计 Token 与共享组件样式，面向 Tailwind CSS v4 CSS-first 工作流。

当前发布版本：`0.6.0`。

## 安装

```bash
pnpm add @yd-uikit/tokens tailwindcss@^4
```

## 使用

```css
/* 应用样式入口 */
@import '@yd-uikit/tokens/theme.css';
@import '@yd-uikit/tokens/base.css';
@import '@yd-uikit/tokens/components.css';
```

- `theme.css`：`@theme` 语义 Token（颜色、字体、圆角、阴影、图表色、暗色覆盖），是设计变量的唯一真源。
- `base.css`：基础重置、排版、焦点与可访问性基线。
- `components.css`：Vue/React 共享的 `.yd-*` 组件样式与 A2UI 文件预览样式。

组件使用语义类，例如 `bg-surface`、`text-foreground`、`text-muted`、`border-border`、`text-danger`，不要写裸色值或引入第二套 CSS 框架。

```ts
import { YD_BREAKPOINTS, YD_CONTROL_SIZES, YD_THEMES, YD_TONES } from '@yd-uikit/tokens'
```

完整规范：[设计系统规范](https://github.com/shibingli/yd-uikit/blob/main/docs/02-设计工程/设计系统规范.md) · [组件设计规范](https://github.com/shibingli/yd-uikit/blob/main/docs/02-设计工程/组件设计规范.md)

## 许可证

Apache License 2.0。
