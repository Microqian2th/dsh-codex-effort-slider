# DSH 推理等级滑条

[![npm 版本](https://img.shields.io/npm/v/dsh-codex-effort-slider)](https://www.npmjs.com/package/dsh-codex-effort-slider)

在 DeepSeek Harness 的模型菜单中，用一条 Codex 风格的滑条调整推理等级。拖动时预览档位，松手时应用屏幕上显示的档位。右键滑条可以调整手感、配色和粒子效果。

[在线试玩](https://htmlpreview.github.io/?https://raw.githubusercontent.com/Microqian2th/dsh-codex-effort-slider/main/preview/panel.html) · [下载发行版](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/latest)

![DSH 真机截图。深色主题下，模型菜单的推理等级为 High，滑轨显示蓝紫色渐变和星点，输入框中的模型按钮带彩环。](preview/screenshots/slider-high-desktop.png)

## 安装

**DSH Desktop** 打开「设置 → 插件 → 添加插件」，输入 `dsh-codex-effort-slider` 并安装。完全退出并重新打开 DSH 后，点开输入框里的模型按钮，就能在支持推理等级的模型菜单中看到滑条。

**Windows ZIP 安装** 从[发行页](https://github.com/Microqian2th/dsh-codex-effort-slider/releases/latest)下载 `dsh-codex-effort-slider-<版本>.zip`，解压到要长期保留的目录，双击 `install.cmd`，然后完全退出并重开 DSH。脚本会备份桌面配置并将插件链接到解压目录。更新时运行新目录里的安装脚本。卸载时，在插件目录打开 PowerShell，运行 `.\install.cmd -Uninstall`，再重开 DSH。

<details>
<summary>其他安装方式</summary>

桌面插件面板也可接受 `github:Microqian2th/dsh-codex-effort-slider`。如果使用非 Desktop 的 profile，可在命令行安装，例如：

```powershell
dsh plugin --profile tui add dsh-codex-effort-slider
```

</details>

## 调整推理等级

1. **手动调档** 在模型菜单里拖动滑条。拖动过程中可以反复预览，松手后才切换档位。滑条获取焦点后也可用方向键调档，用 `Home` 或 `End` 到达两端。
2. **选择 Auto** 如果当前模型支持 Auto，点击滑条**上方的「推理等级」那一行**，在 DSH 的档位列表里选中 Auto。菜单和模型按钮都会显示 Auto。此时可以任意拖动旋钮看粒子效果，松手后旋钮停在当前位置，模型继续使用 Auto。
3. **退出 Auto** 点击同一行，在档位列表中选回 Low、High 等具体档位，滑条就会恢复手动调档。

## 自定义滑条

**右键点击滑条**打开设置。触屏可在滑条上原地长按，键盘可在滑条获得焦点后按 `Shift + F10`。设置即时生效，并保存在当前客户端。

| 设置 | 可选效果 |
| --- | --- |
| 动画效果 | **快速动画**逐档跳动，**简洁动画**更快停稳，**完整动画**保留惯性，**平滑吸附**越过两档中点后平稳靠向下一档。 |
| 渐变色 | 分别调整起始色、中段色和最高档颜色。 |
| 刻度与彩环 | 已经过的刻度可亮白显示、与其余刻度同色或隐藏。模型按钮彩环可单独关闭。 |
| 粒子形状 | 圆点、菱形、四角星、自定义符号。 |
| 粒子效果 | **偶发流星**在轨道上划过，**远景小星**增加第二层星星，**星光微闪**改变星点亮度，**最高档星尘**在进入最高档时短暂迸发。四项可以独立开启或叠加。 |

<details>
<summary>查看更多真机截图</summary>

| 档位 | 浅色主题 | 深色主题 |
| --- | --- | --- |
| Max | ![浅色 Max](preview/screenshots/shot-02.png) | ![深色 Max](preview/screenshots/shot-06.png) |
| High | ![浅色 High](preview/screenshots/shot-03.png) | ![深色 High](preview/screenshots/shot-07.png) |
| Low | ![浅色 Low](preview/screenshots/shot-04.png) | ![深色 Low](preview/screenshots/shot-08.png) |
| Off | ![浅色 Off](preview/screenshots/shot-05.png) | ![深色 Off](preview/screenshots/shot-09.png) |

</details>

## 常见问题

- **安装后找不到滑条？** 完全退出并重新打开 DSH Desktop，然后打开模型菜单。档位由当前模型提供，可以先确认模型菜单中有「推理等级」。
- **列表里找不到 Auto？** Auto 仅在模型提供该档位时出现。
- **拖动或显示异常？** 右键滑条，点击「复制诊断」，并记录插件版本、模型名称和复现步骤。[提交 Issue](https://github.com/Microqian2th/dsh-codex-effort-slider/issues)

## 开发

插件代码位于 [lib/client.js](lib/client.js)，无需构建。它根据当前模型提供的档位绘制滑条，在松手或通过键盘选档时提交。菜单关闭时，模型按钮仍显示当前档位。粒子算法、旋钮几何和菜单定位的历史设计记录可查阅[旧版实现说明](https://github.com/Microqian2th/dsh-codex-effort-slider/blob/21c05de5a7e82f05a35f69113199faa4b08b6e74/README.md#它怎么工作两半)。

使用 Node.js 22 或更新版本运行以下命令：

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行离线回归测试。 |
| `npm run preview` | 生成 `preview/panel.html`，可用浏览器直接打开。 |
| `npm run pack` | 在 Windows 上生成插件 ZIP，输出到 `dist/`。 |

[更新日志与下载](https://github.com/Microqian2th/dsh-codex-effort-slider/releases) · [MIT 许可证](LICENSE)
