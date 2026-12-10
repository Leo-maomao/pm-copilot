# 第三方源码与素材声明

## DeepSeek Harness

- 项目：https://github.com/deepseek-ai/deepseek-harness
- 固定源码版本：`da0d9842537f4ce472691d53ad9467eaa5a0b0a8`
- 许可：MIT，Copyright (c) 2026 DeepSeek
- 适配内容：`packages/client/ui-primitives/src/client/UserMessageBubble.tsx` 与 `UserMessageBubble.module.css` 的用户消息气泡接口和圆角、内边距与文本换行处理。工作台将其接入现有 Markdown 消息，应用自己的主题 Token 和配色。`AppFrame`、工作区行和 `InputBar` 的布局与输入卡片结构作为视觉和交互参考，没有引入 DSH 宿主、Lexical 编辑器或会话运行时。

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

## 双主角壁纸主题

用户提供了 `壁纸1.webp` 和 `壁纸2.webp` 作为本机皮肤素材，工作台将两张图片合成为 `src/assets/workbench-wallpaper.jpg`，作为正式工作台整页背景。不包含 Live2D 或外部皮肤包。壁纸素材的使用范围和权利归属由用户确认；该本地实现不把素材用于发布或再分发。
