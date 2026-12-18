# 第三方组件声明（Third-Party Notices）

YD-UIKit 自身以 Apache License 2.0 发布，版权与来源声明见 `NOTICE`。

YD-UIKit 以本地依赖方式使用以下主要开源项目，运行期不加载远程资源。版本以各包 `package.json` 为准。

| 组件 | 用途 | 许可证 |
|---|---|---|
| Vue 3 | Vue 组件运行时 | MIT |
| React 18/19 | React 组件运行时 | MIT |
| Tailwind CSS v4 | 样式生成与 Token 工具类 | MIT |
| Iconify（`@iconify/utils` / `@iconify-json/lucide`） | 离线图标数据与 SVG 构建 | MIT / ISC（Lucide） |
| BaklavaJS | 工作流节点画布 | MIT |
| markdown-it | Markdown 解析 | MIT |
| KaTeX | 数学公式渲染 | MIT |
| DOMPurify | HTML 净化 | MPL-2.0 OR Apache-2.0 |
| highlight.js | 代码高亮 | BSD-3-Clause |
| Mermaid | Markdown 图表渲染（可选） | MIT |
| A2UI 协议规范 | 智能体界面协议参考 | Apache-2.0 |

发布前应生成 SBOM，并由配置管理员核对许可证与版本锁定结果。