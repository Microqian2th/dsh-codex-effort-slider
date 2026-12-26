# 贡献者

> GitHub 的 [Contributors 图](https://github.com/Microqian2th/dsh-codex-effort-slider/graphs/contributors)是按 commit 自动统计的 ✓，无法手动添加 ✗。
> 这份名单是**人工维护**的 ✓，按实际参与方式分类 ✓。

## 维护

- **Microqian2th** —— 项目作者、维护者、视觉与交互决策、发布把关 ✓

## AI 协作

| 角色 | 名称 | 参与方式 |
| --- | --- | --- |
| 代码实现 | <picture><source media="(prefers-color-scheme: dark)" srcset="preview/codex-icon-dark.png"><img src="preview/codex-icon.png" alt="" width="24" height="24"></picture> **6.2 Astra**（GPT / Codex） | 2.0.0 的外观自定义、粒子形状与特效层、Auto 装饰模式、粒子逻辑重构、性能改动移植、preview 交互页 ✓ |
| 试玩、文档与验证 | <picture><source media="(prefers-color-scheme: dark)" srcset="preview/codex-icon-dark.png"><img src="preview/codex-icon.png" alt="" width="24" height="24"></picture> **6.2 Sol**（GPT / Codex） | 重构在线试玩、更新 README 与功能演示、验证插件稳定性 |
| 审阅与发布 | <img src="preview/deepseek-icon.png" alt="" width="24" height="24"> **DeepSeek Harness · lead** | 代码审阅（回归与契约检查）、issue/PR 回复、npm 与 GitHub Release 发布、文档与交接 ✓ |

## 社区贡献

| 贡献者 | 贡献 |
| --- | --- |
| [Elysia-forever1](https://github.com/Elysia-forever1) | [#41](https://github.com/Microqian2th/dsh-codex-effort-slider/pull/41) 提供模型菜单挂载延迟的对照测量、批量读取星点动画的实现和回归测试。 |
| [Healway](https://github.com/Healway) | [#40](https://github.com/Microqian2th/dsh-codex-effort-slider/pull/40) 提供档位强度排序方案、乱序目录示例和别名映射。 |
| [CaiYan12](https://github.com/CaiYan12) | [#17](https://github.com/Microqian2th/dsh-codex-effort-slider/pull/17) 提出修正 Qoder CN 档位顺序的方案。 |
| [ycy0820](https://github.com/ycy0820) | [#35](https://github.com/Microqian2th/dsh-codex-effort-slider/issues/35) 提出切换模型时沿用推理档位的需求，提供复现步骤、档位匹配方案和本地验证结果。 |
| **CherryMian** | #24：定位并修复拖动期的 layout thrashing（MutationObserver rAF 防抖）✓ |
| **Joey0609** | #26：兼容 Codex 订阅的多行菜单，菜单不再被 resize 关闭 ✓ |
| **Mortal520** | #27：拖动 1:1 跟手 / 零重渲染方案 ✓（方向被采纳并实测，因删除了「档位 → 视觉」渲染通道未直接合并 ✗） |
| **kevindawn11-hash** | #32：把席位查询限定到 composer 子树内，消除长会话流式输出时的全文档查询 ✓（已移植进 2.0.0 ✓） |
| **Yutai233** | #22：预览与宿主提交解耦的探索 ✓（已被后续的零写回方案覆盖） |
| **jackgucarbon** | #21：DeepSeek 鲸鱼蓝细轨 + 深海极光星尘的视觉提案 ✓（形状与特效思路有参考） |

## 问题反馈

以下同学的报告直接推动了修复 ✓：

| 反馈者 | 报告 |
| --- | --- |
| **GUO** | #6：滑条显示异常 ✓ |
| **LYCharon** / **sixzjd** / **baolongzhanshi1873** | #31：模型按钮彩环的入口与开关位置 ✓ |
| **wulutuolaman-username** | #30：Auto 档位不该占用滑条 ✓（促成了 2.0.0 的 Auto 装饰模式） |
| **Ladersbt** | #28：彩环被描到别的按钮上 ✓ |
| **Dobby-IF** | #29：升级说明确认 ✓ |

## 说明

- 本项目**代码**采用 [MIT](LICENSE) ✓。
- AI 参与了代码实现与审阅 ✓ —— 所有改动都经过人工试机验证后才发布 ✓；未经维护者确认的改动不会合入 ✗。
- 如果你参与了本项目但不在名单里 ✓，欢迎开 PR 补上 ✓。
