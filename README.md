# DSH 推理等级滑条

[![npm 版本](https://img.shields.io/npm/v/dsh-codex-effort-slider?label=npm&color=5866cb)](https://www.npmjs.com/package/dsh-codex-effort-slider)
[![每月下载量](https://img.shields.io/npm/dm/dsh-codex-effort-slider?label=downloads&color=4689cd)](https://www.npmjs.com/package/dsh-codex-effort-slider)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-8459e8)](https://github.com/Microqian2th/dsh-codex-effort-slider/blob/v2.0.8/LICENSE)

在 DeepSeek Harness 的模型菜单里，用一条 Codex 风格的滑条调节推理等级。**拖动时预览，松手时换档。** 模型按钮上的档位和颜色也会跟着变化。

[安装插件](#安装) · [在线试玩](https://htmlpreview.github.io/?https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/main/preview/panel.html) · [下载 ZIP](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/latest) · [反馈问题](https://github.com/Microqian2th/dsh-codex-effort-slider/issues)

[![24 秒操作演示。拖到 Max，右键开启 Persistent，选择星云漩涡，再点击 ∞。](https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/v2.0.8/preview/screenshots/slider-tour.webp)](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/download/v2.0.8/dsh-codex-effort-slider-2.0.8-demo.mp4)

[下载高清演示 · 24 秒 · MP4](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/download/v2.0.8/dsh-codex-effort-slider-2.0.8-demo.mp4)　`00:00` 拖动换档　`00:05` 右键设置　`00:10` 粒子动效　`00:16` 进入 ∞

> 演示使用 2.0.8 插件和模拟的 DSH 菜单。首次使用 ∞ 时，请先在「常用」中开启 Persistent。

## 安装

在 DSH Desktop 打开 **设置 → 插件 → 添加插件**，输入以下包名，安装后完全退出并重新打开 DSH。

```text
dsh-codex-effort-slider
```

进入会话，点击输入框里的**模型按钮**。如果当前模型提供推理档位，滑条就会出现在「推理等级」下方。[查看 DSH 实机截图（旧版配色）](https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/v2.0.8/preview/screenshots/slider-high-desktop.png)

<details>
<summary>Windows ZIP 安装、升级与卸载</summary>

1. 从[发行页](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/latest)下载插件 ZIP。
2. 解压到准备长期保留的目录，双击里面的 `install.cmd`。脚本会备份桌面配置，并把插件链接到这个目录。
3. 完全退出并重开 DSH。**安装后请保留解压目录。**

升级时，将新包解压到新目录，运行新版的 `install.cmd` 并重启。确认新版生效后再移除旧目录。

卸载 ZIP 版时，在当前插件目录打开 PowerShell，运行 `.\install.cmd -Uninstall` 并重启 DSH。通过插件面板安装的版本可以直接在面板里卸载。

</details>

<details>
<summary>其他安装方式</summary>

桌面插件面板也可以输入 `github:Microqian2th/dsh-codex-effort-slider`。使用独立的 TUI 配置时，可运行 `dsh plugin --profile tui add dsh-codex-effort-slider`。

</details>

## 第一次换档

试着从 High 拖到 Max，再拖回来。拖动途中可以反复跨档，只有松手时显示的档位会生效。手势被系统取消时，滑条会回到原来的选择。

| 想做什么 | 怎么操作 |
| --- | --- |
| 直接换档 | 点击轨道，或让滑条获得焦点后用方向键调节。`Home` 和 `End` 跳到两端。 |
| 使用 Auto | 点击滑条**上方的「推理等级」行**，从 DSH 官方列表里选择 Auto。此时拖动只改变动画，档位保持 Auto。选回手动档即可恢复换档。 |
| 用滚轮换档 | 右键滑条 → 常用 → 更多档位切换方式 → 滚轮换档。展开菜单并把指针放在滑条上，上滚升档，下滚降档。 |
| 切换模型后保留 High | 「切换模型时沿用档位」默认开启。在同一会话中，新模型支持 High 且仍为默认选择时，会优先沿用 High。 |
| 显示 Off | 在「常用」中开启「显示 Off 档位」。仅支持该档的模型可用。选择 Off 会关闭思考。 |

Auto 和 Off 是否可用取决于模型。当前档位或默认档位为 Off 时，滑条会保留它。已知手动档位按强度排列，DSH 官方列表的顺序保持不变。

## Persistent

**∞ 是插件提供的可选模式。** 例如，在 High 时点击 ∞，滑条会显示 Persistent，模型仍使用 High。再次点击 ∞，就会看到原先的 High。

1. 右键滑条，在「常用」里勾选 **开启 Persistent**。使用 Auto 时，先在官方列表里选回手动档。
2. 点击滑条右侧的 **∞**。也可以把滑块拖过最高档，继续向右拉并按住，看到「松手启用」后松开。
3. 想退出时，再点一次 ∞，或把滑块拖回手动档。右拉距离和按住的时间可以在「右拉与蓄力」里调整。

### 让 ∞ 联动当前会话的目标模式

在「常用」中另行勾选 **进入时插入 /goal**。下次进入 ∞ 时，插件会尝试在当前会话的输入框里插入 DSH 原生的 `/goal` 标记。**填写目标并亲自发送后，目标才会启动。**

如果已经处于 ∞，先退出再进入。已有目标可在 DSH 的目标栏管理。退出 ∞ 不会暂停或清除目标，也不会删除尚未发送的命令。

## 右键设置

右键滑条即可打开设置。触屏可以原地长按。使用键盘时，让滑条获得焦点后按 `Shift + F10`。每次打开滑条都会有气泡引导，勾选「不再提示」后就会隐藏。设置即时生效，并保存在当前客户端。

![新版滑条设置的常用、外观和动效三个页面](https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/v2.0.8/preview/screenshots/slider-settings.png)

| 页面 | 可以调整 |
| --- | --- |
| **常用** | 手感、切换模型时沿用档位、Off、滚轮换档、Persistent 和目标模式联动。 |
| **外观** | 起始色、中段色、最高档颜色，已到达的刻度点和模型按钮彩边。开启 Persistent 后，还能选择蓝紫、碧海、落日、玫瑰预设，或让前面档位的颜色融入 ∞。 |
| **动效** | 粒子形状、自定义符号、偶发流星、远景小星、星光微闪和最高档星尘。开启 Persistent 后，可选经典星空、原生星轨、立体星环或星云漩涡。 |

想试试视频里的星云？开启 Persistent，进入「动效」，选择**星云漩涡**并勾选**远景小星**。回到滑条，点击 ∞，就能看到淡雾汇聚成旋臂。

<details>
<summary>四种手感怎么选？</summary>

| 类型 | 选项 | 拖动与松手时的表现 |
| --- | --- | --- |
| 档位 | 快速 | 旋钮逐档移动，适合快速切换。 |
| 档位 | 平滑 | 越过相邻档位的中点后，旋钮平滑吸附到下一档。 |
| 连续 | 简洁 | 旋钮跟随指针，松手后快速滑回显示的档位。 |
| 连续 | 完整 | 拖动时带惯性，松手后平滑回到显示的档位。 |

</details>

<details>
<summary>如何自定义颜色和粒子？</summary>

- 在「外观」里点击色块。开启 Persistent 后也可以输入十六进制色值。新版蓝紫主题的 High 为 `#a14af2`，Max 为 `#8459e8`。
- 在「动效」里选择圆点、菱形、四角星或自定义符号，例如 `✦`。四种附加特效可叠加。
- 展开「动效参数」可调星点大小、密度和运动速度。选择星云漩涡后，还可以调节云雾浓度和流速。
- 「恢复默认外观」重置配色和动效等外观选项。「恢复默认」还会重置手感和功能开关。

</details>

## 常见问题

**装好后看不到滑条？**　确认已完全退出并重开 DSH，再打开一个支持推理等级的模型。如果使用 ZIP 安装，确认解压目录仍在原处。

**找不到 ∞？**　确认插件已更新至 2.0.8 或更高版本，并在「常用」里开启它。Auto 模式下不会显示 ∞。

**点击 ∞ 后没有出现目标？**　检查「进入时插入 /goal」是否开启。输入框忙碌或当前客户端没有提供命令接口时，可以在 DSH 中手动输入 `/goal`。

**遇到跳档或显示异常？**　右键滑条，点击「复制诊断」。检查内容后，附上 DSH 版本、插件版本、模型名称和复现步骤，[提交 Issue](https://github.com/Microqian2th/dsh-codex-effort-slider/issues)。

## 开发与致谢

运行时逻辑在 [lib/client.js](https://github.com/Microqian2th/dsh-codex-effort-slider/blob/v2.0.8/lib/client.js)，无需构建。使用 Node.js 22 或更新版本，在源码目录运行以下命令。

```sh
npm test
npm run preview
```

第二条命令会生成本地交互预览文件 `preview/panel.html`。可直接在浏览器里打开，预览页不会向 DSH 会话发送消息。

感谢社区提出的[切换模型沿用档位](https://github.com/Microqian2th/dsh-codex-effort-slider/issues/35)和[滚轮换档](https://github.com/Microqian2th/dsh-codex-effort-slider/issues/37)建议，以及对[长会话性能](https://github.com/Microqian2th/dsh-codex-effort-slider/pull/32)的改进。

AI 协作　<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/v2.0.8/preview/codex-icon-dark.png"><img src="https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/v2.0.8/preview/codex-icon.png" alt="" width="22" height="22"></picture> **Codex** · <img src="https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/v2.0.8/preview/deepseek-icon.png" alt="" width="22" height="22"> **DeepSeek Harness**

[贡献者](https://github.com/Microqian2th/dsh-codex-effort-slider/blob/v2.0.8/CONTRIBUTORS.md) · [版本记录](https://github.com/Microqian2th/dsh-codex-effort-slider/releases) · [旧版实现说明](https://github.com/Microqian2th/dsh-codex-effort-slider/blob/21c05de5a7e82f05a35f69113199faa4b08b6e74/README.md#它怎么工作两半) · [MIT 许可证](https://github.com/Microqian2th/dsh-codex-effort-slider/blob/v2.0.8/LICENSE)
