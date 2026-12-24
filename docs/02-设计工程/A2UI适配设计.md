# A2UI 适配设计

## 1. 目标

让智能体以声明式 JSON 驱动公司统一组件，支持 Vue/React 共享协议语义、数据绑定、模板子项、动作回传与显式降级；运行期不执行协议数据。

## 2. 协议版本与消息

| 版本 | 消息 |
|---|---|
| v1.0 | `createSurface`、`updateComponents`、`updateDataModel`、`deleteSurface` |
| v0.9 | 同上（`version: v0.9 / v0.9.1`） |
| v0.8（归一化） | `beginRendering`、`surfaceUpdate`、`dataModelUpdate`、`deleteSurface` |

`createSurface` 可带 `components`/`dataModel`；`updateComponents` 合并组件；`updateDataModel` 按 JSON Pointer 更新；根组件默认 `root`，缺失时推断无引用组件。

## 3. 数据绑定与模板

- `{'@path':'/user/name'}` 或 `{path:'/user/name'}`；相对路径以当前 `scope` 为基准。
- 模板子项 `{componentId, path}`：按数据数组展开，每项 `scope = path/index`，键唯一。
- 动态值支持 `literalString/literalNumber/literalBoolean/literal` 与普通字面量。
- 函数调用 `{'@call':...}` 永不执行；解析为 `undefined` 并通过 `A2UI_WARNING_CODES.a2ui_unresolved_call` 显式上报，Vue/React 渲染可见降级提示。`functionCall.args` 会按当前数据模型递归解析（`@path`/literal/嵌套对象/数组），只回传不执行；无 `call`/`name` 或未知动作产生 `a2ui_invalid_function_call`/`a2ui_unknown_action` 警告。基础目录以外组件按未知组件降级并显示提示。

## 4. 基础目录映射

| A2UI | YD 组件/元素 |
|---|---|
| Text | 文本块（caption/body） |
| Image / Icon / Video / AudioPlayer | img / 离线图标 / video / audio |
| Row / Column / List | flex 布局（justify/align/direction/weight） |
| Card | `.yd-card` |
| Tabs | `.yd-tablist` + 递归子项 |
| Modal | YdDialog（trigger/content） |
| Divider | hr / 竖线 |
| Button | YdButton（default/primary/borderless） |
| TextField | YdInput/YdTextarea（shortText/longText/number/obscured） |
| CheckBox | YdCheckbox |
| ChoicePicker | YdCheckboxGroup/YdRadioGroup/chips（multipleSelection/mutuallyExclusive/filterable；Vue/React 均支持过滤） |
| Slider | YdSlider（min/max/steps） |
| DateTimeInput | YdDatePicker + YdTimePicker（Vue）/原生 date/time（React）；两者均拆分 ISO 值 |
| **Chart（扩展）** | YdChart（line/bar/area/pie/sparkline） |

### 4.1 宿主自定义目录（Host Kit）

渲染器不新增业务组件、不新增包入口，只在现有实现上接受宿主目录：

```ts
// Vue：@yd-uikit/vue/a2ui
catalogs?: Record<string, Record<string, Component>>
renderText?: (text: string, node: A2uiComponent) => string | VNode

// React：@yd-uikit/react/a2ui
catalogs?: Record<string, Record<string, ComponentType<A2uiComponentContext>>>
renderText?: (text: string, node: A2uiComponent) => ReactNode
```

- 查找顺序：`catalogs[surface.catalogId]` → `catalogs.basic` → 内建基础目录；命中即覆盖内建同名类型（例如宿主 `Text`）。
- 自定义组件仅作为叶子渲染，不自动递归其 `children`；宿主需要组合时自行渲染并承担组件数与深度预算。
- context 固定为 `node`、`data`、`scope`、`surfaceId`、`catalogId`、`readonly`、`resolveText`、`resolveValue`、`dispatch`、`setData`，不暴露可变 `A2uiStore`；读写经 `setData`，相对路径以节点 `scope` 为基准。
- 只读表面 `dispatch`/`setData` 无效；自定义组件渲染异常由错误边界降级为可见警告（`a2ui.component_error`），其余节点继续渲染。
- 未知类型仍按现有降级显示警示；递归/深度、组件数、字符串等硬限额保持不变。
- 自定义组件是宿主可信代码：只使用 Yd 组件或经审查的宿主原语，媒体/链接使用安全 URL 白名单（`safeMediaUrl`/`isSafeLinkUrl`），协议数据不得作为 HTML 注入，SSR 不得访问 `window`。

## 5. 动作

- v1：`{event:{name,userMessage?,context:{key:DynamicValue}}}` 或 `{functionCall:...}`。
- v0.8：`{name,context:[{key,value}]}` 归一化。
- 回传：`{version:'1.0',action:{name,surfaceId,sourceComponentId,timestamp,context,args?}}`；`args` 已递归解析。
- `A2uiProcessResult.warnings`、`A2uiStore.warnings`/`clearWarnings()` 暴露协议告警；`collectA2uiValueWarnings` 可在渲染前收集 `@call`。
- 上下文值在派发时按当前数据模型解析；动作不得触发任意脚本。

## 6. 运行时架构

`A2uiStore`（headless）维护 surfaces/components/data/version，提供 `process`、`childRefs`、`singleChildRef`、`setData`、`buildAction`。Vue/React 渲染器订阅 version，递归渲染；本地交互状态（输入草稿、标签页、弹窗）保存在表面运行时，不回写协议除非绑定路径存在。宿主 `catalogs`/`renderText` 只存入表面运行时并向下传递，不进入协议存储。

## 7. 安全与性能

- 消息必须为对象；组件 ID/类型/属性白名单映射；未知组件显示警示。
- 路径解析仅 JSON Pointer，禁止 eval；URL 仅允许 http(s)/相对/blob/data 媒体类型。
- 渲染树深度/列表大小由上屏数据控制；大列表建议虚拟化组件扩展。
- 主题仅接受合法十六进制颜色；不覆盖组件语义以外样式。

## 8. 测试

- 路径解析/不可变更新/模板展开/动作上下文/v0.8 归一化/未知消息；
- Vue/React 基础目录渲染、按钮动作、表单写回、Chart 扩展；
- Host Kit：注册、覆盖内建目录、surface catalog 优先级、未知类型降级、context `dispatch`/`setData`、只读无副作用、宿主组件抛错降级、Vue `renderText`，以及叶子渲染语义；
- 恶意/畸形消息不崩溃、不执行代码。