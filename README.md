# DSH 推理等级滑条

[![npm 版本](https://img.shields.io/npm/v/dsh-codex-effort-slider?label=npm&color=007ec6)](https://www.npmjs.com/package/dsh-codex-effort-slider?activeTab=readme)
[![npm 月下载量](https://img.shields.io/npm/dm/dsh-codex-effort-slider?label=downloads&color=4d93f8)](https://www.npmjs.com/package/dsh-codex-effort-slider?activeTab=readme)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-8b5cf6)](LICENSE)

为 DeepSeek Harness 的模型菜单加上一条 **Codex 风格的推理等级滑条**。拖过不同档位时，颜色和星尘跟着旋钮变化，松手才应用看到的档位。右键就能换配色、叠加粒子特效，或换一种拖动手感。

[在线试玩](https://htmlpreview.github.io/?https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/main/preview/panel.html) · [下载最新版](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/latest) · [安装](#安装) · [右键菜单](#右键菜单)

![三种滑条外观渲染。紫色星云、青蓝渐变和暖色星芒都保留 DSH 中的圆角矩形旋钮。](preview/screenshots/v2-slider-gallery.png)

## 功能演示

![功能演示。把滑条从 High 拖到 Max，松手切档。在滑条上方的官方列表选中 Auto 后，继续随意拖动，档位依然显示 Auto。](preview/screenshots/v2-slider-demo.gif)

| 操作 | 效果 |
| --- | --- |
| **拖动与松手** | 位置、颜色、粒子和当前预览档位一起变化。松手后才应用屏幕上显示的档位。 |
| **档位顺序** | 已知手动档位从左到右由弱到强排列。自定义档位若无法识别，就保留在原来的可见位置。排序仅影响滑条，DSH 官方列表保持原样。 |
| **切换模型** | 从 2.0.5 起，同一会话内默认沿用已选的手动档位。例如从 High 切到默认 Low 的模型，只要它支持 High，就会选回 High。[功能建议 #35](https://github.com/Microqian2th/dsh-codex-effort-slider/issues/35) |
| **拖动被中断** | 系统取消手势时，滑条撤销预览，恢复已选档位。在触屏上，只有开始拖动的那根手指松开才会提交，另一根手指松开时可以继续拖。 |
| **选中 Auto** | 点击滑条**上方的「推理等级」行**，在 DSH 档位列表里选 Auto。菜单和模型按钮都显示 Auto，拖动只改变装饰效果，松手后旋钮停在当前位置。 |
| **切回手动** | 在同一个官方列表里选回具体档位，滑条会对齐到所选档位并恢复手动调节。 |

Auto 由模型提供。手动调档时，滑条最右端对应模型提供的最高**手动**档。滑条获得焦点后可用方向键调节，`Home` 和 `End` 到达两端。在 Auto 下，这些按键同样只移动装饰。

<details>
<summary>查看 DSH 客户端实机截图</summary>

![DSH 深色主题实机截图，模型菜单中的 High 档滑条和下方的模型按钮。](preview/screenshots/slider-high-desktop.png)

</details>

## 安装

**DSH Desktop** 打开「设置 → 插件 → 添加插件」，输入 `dsh-codex-effort-slider`。安装后完全退出并重新打开 DSH，再打开会话里支持推理等级的模型菜单。

**Windows ZIP** 到[发行页](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/latest)下载 ZIP，解压到要长期保留的目录，双击 `install.cmd` 后完全退出并重开 DSH。脚本会备份桌面配置，并把插件链接到解压目录。

**从旧 ZIP 升级到 2.0.3 或更高版本**时，把新版解压到准备保留的目录，双击**新版目录里的** `install.cmd`。安装器会检查 DSH 当前指向哪个目录，切换到新版后再读回插件清单。看到安装成功后，完全退出并重开 DSH。[2.0.3 发布说明](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/tag/v2.0.3)

<details>
<summary>其他安装方式与卸载</summary>

- 桌面插件面板也可以输入 `github:Microqian2th/dsh-codex-effort-slider`。
- 使用非 Desktop 的 profile 时，可运行 `dsh plugin --profile tui add dsh-codex-effort-slider`。
- 卸载 ZIP 版时，在插件目录打开 PowerShell，运行 `.\install.cmd -Uninstall`，然后完全退出并重开 DSH。
- 通过插件面板安装的版本可以在面板中管理和卸载。

</details>

## 右键菜单

在滑条上点**右键**打开设置。触屏可以原地长按，键盘可以在滑条获得焦点后按 `Shift + F10`。设置即时生效，并保存在当前客户端。

设置分为「手感」「功能」「外观」三组。[在线试玩](https://htmlpreview.github.io/?https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/main/preview/panel.html)中可切换档位示例，观察滑条和模型按钮的变化。

### 选择适合自己的手感

| 类型 | 选项 | 拖动感受 |
| --- | --- | --- |
| 档位 | 快速 | 旋钮逐档移动，快速切换到下一格。 |
| 档位 | 平滑 | 越过两档中点后，旋钮平稳靠向新档位。 |
| 连续 | 简洁 | 旋钮连续跟随指针，松手后快速滑回显示的档位。 |
| 连续 | 完整 | 保留拖动惯性，松手后平滑回到显示的档位。 |

### 功能

- **切换模型时沿用档位**默认开启。插件先匹配档位 ID，再匹配名称（忽略大小写和空格），都不匹配时按相对位置选择最近的手动档。切换会话、使用 Auto 或新模型已有非默认选择时，保留 DSH 的选择。
- **显示 Off 档位**默认关闭。使用 DeepSeek 账号或官方 API 时，开启后可在支持 Off 的模型上手动关闭思考。若 Off 是当前档位或模型默认档，滑条仍会显示它。开关本身不改变推理等级，按比例换档也不会把普通档映射到 Off。
- **更多档位切换方式 → 滚轮换档**默认关闭。开启后，展开模型菜单并将鼠标放在滑条上，向上滚提高一档，向下滚降低一档。触控板轻扫按一档处理，连续滚动会合并提交。收起的模型按钮和其他区域不响应换档，Auto 模式保留原有行为。[功能建议 #37](https://github.com/Microqian2th/dsh-codex-effort-slider/issues/37)

### 配色、刻度和粒子

- **配色**可以分别调整起始色、中段色和最高档颜色。使用 Off 时，档位文字保留客户端的原有颜色。
- **刻度**可让已经经过的点亮白显示、与其余刻度同色，或隐藏。**模型按钮彩环**有独立开关。
- **粒子形状**提供圆点、菱形、四角星和自定义符号。在符号框里输入一个字符即可尝试，例如 `✦`。
- **恢复默认外观**重置刻度、彩环、配色和粒子设置。**恢复默认**还会重置手感和功能开关。

### 可叠加的粒子效果

| 效果 | 开启后会看到什么 |
| --- | --- |
| 偶发流星 | 流星带着短尾从点亮的轨道划过。 |
| 远景小星 | 在原有粒子背后多出一层较小的星点，拉开层次。 |
| 星光微闪 | 星点错开明暗变化，让轨道有轻微闪烁。 |
| 最高档星尘 | 跨入最高档时，旋钮附近短暂迸发一簇星光。 |

## 常见问题

- **装好后怎么找滑条？** 完全退出并重开 DSH，进入会话，点击输入框中的模型按钮。当前模型支持推理等级时，滑条出现在该设置行下方。
- **为什么档位列表里没有 Auto？** 换到模型本身提供 Auto 的会话，才会在官方列表里看到它。
- **遇到跳档、颜色或菜单显示异常？** 右键滑条点「复制诊断」，并记录 DSH 版本、插件版本和模型名称。[提交 Issue](https://github.com/Microqian2th/dsh-codex-effort-slider/issues)

## 贡献者

AI 协作　<picture><source media="(prefers-color-scheme: dark)" srcset="preview/codex-icon-dark.png"><img src="preview/codex-icon.png" alt="" width="24" height="24"></picture> **Codex** · <img src="preview/deepseek-icon.png" alt="" width="24" height="24"> **DeepSeek Harness**

代码实现、审阅与发布、社区贡献的完整名单见 [CONTRIBUTORS.md](CONTRIBUTORS.md)。

## 开发与致谢

运行时逻辑位于 [lib/client.js](lib/client.js)，无需构建。插件从当前模型目录读取档位，在官方模型菜单内挂载滑条。v2.0.0 将菜单按钮的查找范围缩到当前输入框，以减少长会话流式输出时的全页查询。[性能改动 PR #32](https://github.com/Microqian2th/dsh-codex-effort-slider/pull/32)

| 命令 | 用途 |
| --- | --- |
| `npm test` | 使用 Node.js 22 或更新版本运行离线回归测试。 |
| `powershell -NoProfile -ExecutionPolicy Bypass -File test/install-upgrade.ps1` | 在临时配置目录中验证 ZIP 安装、跨目录升级和卸载。 |
| `npm run preview` | 生成本地交互页 `preview/panel.html`，可直接在浏览器打开。 |
| `npm run pack` | 在 Windows 上生成插件 ZIP，输出到 `dist/`。 |

[版本记录](https://github.com/Microqian2th/dsh-codex-effort-slider/releases) · [旧版实现说明](https://github.com/Microqian2th/dsh-codex-effort-slider/blob/21c05de5a7e82f05a35f69113199faa4b08b6e74/README.md#它怎么工作两半) · [MIT 许可证](LICENSE)
