# CLAUDE.md — YD-UIKit 协作约定

本文件补充 Claude 在本仓库的工作方式，不替代 `AGENTS.md`。开始前先读 `AGENTS.md`、`docs/文档总览.md` 与本次相关章节；冲突时以更严格的安全、合规与可访问性要求为准。

## 1. 一句话

YD-UIKit 是企业级、离线优先的 UI/UX 组件系统：Vue 3 原生优先，React 18/19 复用同一 Token/样式/无头核心，Tailwind v4 + 离线 Iconify + 内建 i18n/主题 + 原生 A2UI/工作流/Markdown/AI 会话。

## 2. 开始前

1. 读 `AGENTS.md` 与 `docs/文档总览.md`。
2. 判断变更属于 `tokens`、`icons`、`headless`、`vue`、`react`、`playground` 或文档域。
3. 确认是否影响公共 API、Token 契约、A2UI/工作流协议、离线资产、可访问性。
4. 不确定先提问；不要猜测安全、权限、协议与数据删除设计。

## 3. 工作方式

- 小步：先读代码/测试，再写计划；计划 ≤10 步。
- TDD：先写失败测试，再实现；修复缺陷先补回归测试。
- 每轮改动后运行验证；最多 3 轮；未收敛输出诊断报告。
- 文档同步：组件示例、i18n（中/英）、明暗主题、键盘/ARIA、测试、RTM。
- 测试资产只放 `scripts/`、`test/`、`.cache/`；不要散落到仓库根。
- 所有 AI/智能体交互使用中文；代码标识符、协议字段、命令保持原文。

## 4. 验证命令

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm verify:offline
pnpm verify:icons
pnpm verify:size
```

局部：

```bash
pnpm --filter @yd-uikit/vue build
pnpm --filter @yd-uikit/react build
pnpm --filter @yd-uikit/playground build
```

Windows 使用 PowerShell 7（`pwsh`）：

```powershell
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$PSDefaultParameterValues['*:Encoding'] = 'utf8NoBOM'
pnpm install
pnpm typecheck
pnpm test
pnpm build
if ($LASTEXITCODE -ne 0) { throw 'build failed' }
```

## 5. 关键约束速查

- Vue 3 + `<script setup lang="ts">`；React 18/19 函数组件；TypeScript strict；禁止 `any`。
- Tailwind v4：Token 只在 `packages/tokens/src/theme.css`；共享样式在 `components.css`；禁止裸色值与第二套 CSS 框架。
- 组件命名 `Yd*`，CSS 类 `yd-*`；公共导出只从包入口/子入口。
- 悬停与指针焦点不做装饰性高亮；键盘焦点保留 `:focus-visible` 最小指示。
- 页面工作台默认流式铺满，宽屏两侧不留白；阅读页才限制最大宽度。
- 所有可见文案走 i18n；默认 `zh-CN`，支持 `en-US`；Key 英文 `snake_case`。
- 图标只来自本地 Iconify 子集；禁止远程图标/字体/CDN/遥测。
- 离线资产门禁：`verify:offline` 必须通过；禁止 source map。
- 长列表/日志/大表虚拟化；常量 DOM 分页；重型入口按需。
- AI 会话：Enter 发送、Shift+Enter 换行；单行/多行；深度思考开关；消息下方悬停工具栏默认复制/赞/踩；SSE/WS 原生流；Markdown+KaTeX+Mermaid+A2UI。
- A2UI：v1.0/v0.9/v0.8；未知组件显式降级；动作回传协议格式固定；Chart 为扩展组件。
- 工作流：BaklavaJS + headless 校验/执行；未知类型/环路/悬空边/必填缺失阻断运行。
- 包管理：开发 pnpm；消费 npm/yarn/bun 均可；发布包标准 semver，无 pnpm 专有协议。

## 6. 注释与日志

- 单行：`English | 中文`。
- 多行：英文块在上、中文块在下，均不可缺。
- 用户文案单语、可操作；日志字段 `snake_case`、错误码 ASCII。
- 禁止在注释/日志/测试夹具中出现密钥、Token、PII、Prompt/输出原文。

## 7. Git 与 PR

- 分支：`feat/<scope>`、`fix/<scope>`、`chore/<scope>`；不直接提交默认分支。
- 中文 Conventional Commits：`<类型>(<范围>): <中文简述>`；动词开头、≤50 字、不加句号。
- 作者身份：

```powershell
git -c user.name="Eric Shi" -c user.email="shibingli@sina.com" commit -m "..."
```

- 提交末尾：

```text
Co-Authored-By: Eric Shi <shibingli@sina.com>
Generated with [Yun-Dev](https://yun-dev.cn)
```

- 禁止 AI 作者/共同作者署名；PR 末尾添加 `Generated with [Yun-Dev](https://yun-dev.cn)`。
- PR 必含：目的、影响、测试证据、风险与回滚、关联需求/设计/验证章节。
- 不提交构建产物、密钥、大文件；不修改 `LICENSE` 版权行与 `docs/05-归档/`。

## 8. 禁止清单

- ❌ CDN、外部字体、外部图标 API、外部遥测、远程 source map。
- ❌ 裸色值、第二套 CSS 框架、绕过 Tailwind Token。
- ❌ `eval`/`new Function`/内联脚本；不可信 HTML。
- ❌ 删除测试、弱化断言、跳过验证。
- ❌ 硬编码密钥/Token/密码；前端长期存储 Token。
- ❌ 在提交/PR/分支/注释/文档中出现 AI 标识。
- ❌ 把未实现能力写成已交付。

## 9. 何时停下来问

- 改变 Token/组件 API/A2UI/工作流协议。
- 新增重型依赖或改变离线/安全策略。
- 访问敏感数据、删除数据、改权限或网络配置。
- 需求冲突、验证无法收敛或范围边界不清。

## 10. 推荐阅读顺序

| 任务 | 先读 |
|---|---|
| 通用 | `AGENTS.md` → `docs/文档总览.md` → 本文件 |
| 设计系统/组件 | `docs/02-设计工程/设计系统规范.md`、`组件设计规范.md` |
| AI/A2UI/工作流 | `docs/02-设计工程/A2UI适配设计.md`、`工作流编排设计.md` |
| 需求/验证 | `docs/01-需求工程/软件需求规格说明书.md`、`docs/03-验证与确认/测试用例.md` |
| 用户文档 | `docs/06-用户文档/` |

---

_与 `AGENTS.md` 配套；冲突时以更严格的安全、合规与可访问性要求为准。_