# 第三方组件声明（Third-Party Notices）

YD-UIKit 自身以 Apache License 2.0 发布，版权与来源声明见 `NOTICE`。

YD-UIKit 以本地依赖方式使用以下主要开源项目，运行期不加载远程资源。版本以各包 `package.json` 为准。

| 组件                                                 | 用途                      | 许可证                |
| ---------------------------------------------------- | ------------------------- | --------------------- |
| Vue 3                                                | Vue 组件运行时            | MIT                   |
| React 18/19                                          | React 组件运行时          | MIT                   |
| Tailwind CSS v4                                      | 样式生成与 Token 工具类   | MIT                   |
| Iconify（`@iconify/utils` / `@iconify-json/lucide`） | 离线图标数据与 SVG 构建   | MIT / ISC（Lucide）   |
| BaklavaJS                                            | 工作流节点画布            | MIT                   |
| markdown-it                                          | Markdown 解析             | MIT                   |
| KaTeX                                                | 数学公式渲染              | MIT                   |
| DOMPurify                                            | HTML 净化                 | MPL-2.0 OR Apache-2.0 |
| highlight.js                                         | 代码高亮                  | BSD-3-Clause          |
| Mermaid                                              | Markdown 图表渲染（可选） | MIT                   |
| A2UI 协议规范                                        | 智能体界面协议参考        | Apache-2.0            |

发布前应生成 SBOM，并由配置管理员核对许可证与版本锁定结果。

## 完整许可证文本

以下文本按上游 `LICENSE` 原文收录，版权行保持上游声明。中文说明仅用于定位，不改变许可证含义。

### KaTeX（MIT）

用于数学公式渲染。版权归 Khan Academy 及其他贡献者所有。

```text
The MIT License (MIT)

Copyright (c) 2013-2020 Khan Academy and other contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Lucide（ISC）

用于离线图标数据（`@iconify-json/lucide`）。版权归 Lucide Contributors 所有。

```text
ISC License

Copyright (c) Lucide Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

### BaklavaJS（MIT）

用于工作流节点画布。版权归 newcat 所有。

```text
MIT License

Copyright (c) 2021 newcat

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Iconify（MIT）

用于离线图标数据与 SVG 构建（`@iconify/utils`）。版权归 Vjacheslav Trushkin 所有。

```text
MIT License

Copyright (c) 2021-PRESENT Vjacheslav Trushkin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 同步与维护

`THIRD-PARTY-NOTICES.md` 为唯一来源。发布前运行 `node scripts/copy-notices.mjs`，将本文件同步到各发布包，确保 npm tarball 内的 `NOTICE` 引用可解析。
