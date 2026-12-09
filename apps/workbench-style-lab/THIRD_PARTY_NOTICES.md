# 第三方代码与素材声明

本演示的 `console` 方向包含从以下 MIT 许可项目适配的源码片段、调色板数据和样式组织方法。代码适配到本演示的 React/CSS 结构，保留原作者及上游来源信息。

## DeepSeek Harness

- 项目：https://github.com/deepseek-ai/deepseek-harness
- 固定源码版本：`da0d9842537f4ce472691d53ad9467eaa5a0b0a8`
- 许可：MIT，Copyright (c) 2026 DeepSeek

| 演示源码（`src/vendor/dsh/`） | 上游源码（`packages/client/`） | 适配内容 |
| --- | --- | --- |
| `AppFrame.tsx`、`AppFrame.css` | `ui-layout/src/client/AppFrame.tsx`、`AppFrame.module.css` | 三栏网格和分栏调整。React children 接收工作台内容，默认列宽按演示场景计算。 |
| `DshNavigationRow.tsx`、`DshNavigationRow.css` | `ui-workspace/src/client/rows/Rows.tsx`、`Rows.module.css`，`ui-sidebar/src/client/SidebarRoot.module.css` | 会话行的图标、文字、截断与底色内缩机制映射到资料和会话导航，由演示控制选中项。 |
| `UserMessageBubble.tsx`、`UserMessageBubble.module.css` | `ui-primitives/src/client/UserMessageBubble.tsx`、`UserMessageBubble.module.css`，`ui-chat/src/client/chat/MessageItem.module.css` | 用户气泡及其在消息列中的对齐，颜色由 Everforest Token 提供。 |
| `AssistantResponse.tsx`、`AssistantResponse.module.css`、`ConversationViewport.css` | `ui-chat/src/client/chat/AssistantMarkdown.tsx`、`AssistantMarkdown.module.css`、`ChatView.module.css`，`ui-conversation/src/client/skeleton/ConversationRoot.module.css` | 助手回复正文结构、字号行高、回复前后间距及居中的会话阅读列。回复内容由演示提供。 |
| `InputBar.tsx`、`InputBar.module.css` | `ui-conversation/src/client/skeleton/InputBar.tsx`、`InputBar.module.css`，`ui-conversation/src/client/input/editor/view-binding.ts` | 输入栏结构、浮起表面、发送图标及输入键盘处理。受控原生文本域和表单承载演示草稿及发送动作，对应上游 Lexical 和会话 API 的接缝。 |

这些源码通过普通 React props 和 CSS Token 接入演示场景。保留原许可文本供追溯。

```text
MIT License

Copyright (c) 2026 DeepSeek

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

## dsh-everforest

- 项目：https://github.com/FormalistBlue/dsh-everforest
- 包版本：`1.7.3`
- 固定源码版本：`d9a68d8971ba7311d3e9364d50695ded3a6b5020`
- 许可：MIT，Copyright (c) 2026 FormalistBlue
- 适配内容：`src/palette.js` 中 dark-soft 调色板数据，以及 `src/tokens.js`、`src/active-session.js`、`src/chat-bubble.js`、`src/color-mode.js` 中语义 Token 映射、会话状态、聊天表面和内容层级的样式组织片段。演示按自身 DOM 和 CSS 结构重写这些映射，不包含 DSH 插件运行时、注入逻辑或 DSH 专属选择器。

```text
MIT License

Copyright (c) 2026 FormalistBlue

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

### 调色板上游来源

`dsh-everforest` 的调色板数据及语义映射注明采用以下 MIT 项目作为上游来源。本演示使用的 dark-soft 色值源自 Everforest 官方调色板，角色映射参考 Everforest Enchanted。

- Everforest：https://github.com/sainnhe/everforest ，`palette.md` @ `85a86eb`，Copyright (c) 2019 sainnhe。
- Everforest Enchanted：https://github.com/FireIsGood/obsidian-everforest-enchanted ，`theme.css` @ `bdd7ac7`，Copyright (c) 2023 FireIsGood。

```text
MIT License

Copyright (c) 2019 sainnhe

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

```text
MIT License

Copyright (c) 2023 FireIsGood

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
