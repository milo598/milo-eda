# Milo EDA

**在嘉立创 EDA 专业版里，用同一个面板画原理图、查 PCB 走线、定位问题。**

[下载完整项目 ZIP](https://github.com/milo598/milo-eda/archive/refs/heads/main.zip) · [下载 v0.4.0 扩展](https://github.com/milo598/milo-eda/raw/refs/heads/main/install/milo-eda_v0.4.0.eext) · [从零开始操作](docs/workflow.md) · [测试与限制](docs/verification.md)

Milo EDA 由 milo598 维护，从 Codex for EDA v0.3.0 的原理图面板发展而来。v0.4.0 是首个提供 PCB 审板功能的预览版。你可以先看一条走线为何被标记，跳到板上核实，再决定是否把摘要交给 Codex。

## 第一次打开

1. 下载完整项目 ZIP 并解压。打开嘉立创 EDA 专业版桌面端，进入 **高级 → 扩展管理器 → 导入**。
2. 选择 `install/milo-eda_v0.4.0.eext`，启用 **Milo EDA**。在 **高级 → Milo EDA → 打开设计助手** 找到面板。原来的 Codex for EDA 可保留。
3. 选择 **PCB 审板 → 示例板**。示例包含 1 个器件、4 段直线和 2 个过孔。筛选“回流待查”，应该只剩 SCL 一条提示。示例不会读取当前工程。
4. 要检查自己的设计，打开 PCB，点击 **读取并检查**。修改图纸后请重新读取。之前的结果只对应当时的快照。

## 一块板的使用流程

```mermaid
flowchart LR
    A[描述电路] --> B[预览器件和端点]
    B --> C[确认写入原理图]
    C --> D[在 EDA 内同步到 PCB]
    D --> E[布局与布线]
    E --> F[读取并检查]
    F --> G[定位与复核]
    G --> H[严格 DRC 和报告]
    G -->|手动修改后重查| F
```

| 要做的事 | 从哪里开始 | 需要准备什么 |
| --- | --- | --- |
| 查走线、回流孔、分叉与转角 | PCB 审板 → 读取并检查 | 只需安装扩展并打开 PCB |
| 运行设计规则检查 | 读取并检查 → 严格 DRC | 先在 EDA 中重建覆铜 |
| 发截图、生成原理图、分析审板摘要 | 原理图与问答 | 连接本机 Codex |
| 查看 5 个阶段和 9 类专项规范 | PCB 审板 → 设计流程 → 读取外部规范 | 连接器和可选布局模块 |
| 调用外部走线评分脚本 | 读取并检查 → 扩展评分 | 上述环境及 Python 3.10 或更新版本 |

**本版的写入范围限于原理图新增器件和网络。** 原理图转 PCB 由嘉立创 EDA 完成。PCB 侧提供只读检查、坐标定位、严格 DRC 和报告，不会自动移动器件、布线、修改网络或下单。

## 启用 Codex 和外部评分

Windows 用户先准备 Node.js 20 或更新版本和已登录的 Codex CLI。双击根目录的 `start.cmd`，保持窗口打开，把配对码粘贴到「原理图与问答」。关闭连接器后配对失效。命令行也可以运行 `node connector/relay.mjs`。

如需接入 [staystrongluo-eng/lceda-layout-skill](https://github.com/staystrongluo-eng/lceda-layout-skill)，双击 `enable-layout.cmd` 确认下载，或在根目录执行 `node connector/enable-layout.mjs`。仅第一次准备模块需要访问 GitHub。模块装好后，在 Milo EDA 里直接看规范和评分，无需另装一个 EDA 扩展。已经有对应版本的用户可以设置 `MILO_LAYOUT_DIR` 指向本地仓库，再启动连接器。

## 代码和数据从哪里来

- Milo EDA 包含插件界面、原理图预览与写入、本地连接器、独立几何筛查、快照转换、定位、报告及测试。开发与测试使用了 Codex 辅助。
- 可选模块的设计规范、规则和 Python 评分脚本来自 **staystrongluo-eng** 的 [lceda-layout-skill，固定提交 f0c8f70](https://github.com/staystrongluo-eng/lceda-layout-skill/tree/f0c8f704b0ee6940ca172e847c1cef746c1fc517)。本仓库只提供适配代码、上游链接和校验值。上游源文件及工程案例未随包分发。
- 本地几何检查和扩展评分不会把工程发送给模型。点击「把摘要填入对话」只生成草稿。点击「发送」或「生成原理图」会把相应输入、所选图片和图纸上下文交给 Codex。配对码、工程和报告都应保存在自己的设备上。
- 本项目为独立开发的扩展。尚未指定公开再分发许可证。上游材料的权利归各自作者所有。

## 开发与验证

```sh
python tools/build.py
node --test tests/review.test.cjs
```

源码在 [extension](extension)，连接器在 [connector](connector)。打包仅使用 Python 标准库，不需要 npm install。可选模块的测试在设置 `MILO_LAYOUT_DIR` 后启用。更多细节见 [验证记录](docs/verification.md)。
