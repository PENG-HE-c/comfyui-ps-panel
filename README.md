# ComfyUI ↔ Photoshop 桥接面板

在 Photoshop 里直接调用本地 ComfyUI：**从 PS 取图 → 跑你自己的工作流 → 结果写回 PS**。CEP 扩展面板，不需要来回导出导入，也不用在 ComfyUI 网页上手动操作。

> 适合已经有 ComfyUI 工作流、想把「修图 / 洗图 / 高清放大 / 扩图 / 实时绘画」搬进 PS 工作流的用户。

---

## 功能

### 本地工作流
- 读取 ComfyUI `user/default/workflows` 目录，下拉选择任意工作流
- 自动把 UI 工作流 JSON 转成 API 格式（含 PrimitiveNode 等虚拟节点内联），不需要手动导出 API 文件
- 取图来源：整幅文档 / 活动图层（保留透明）/ 当前选区
- 结果回写：新文档 / 当前画布新建图层 / 就地粘贴，完成后恢复原图层可见性
- 实时进度条、取消任务、失败清理、一键释放显存

### 智能节点识别
- **提示词输入框**：自动定位工作流里的提示词节点；下拉选择或手填节点 ID，按工作流分别记忆
- 工作流**没有提示词节点**时隐藏提示词输入；提示词节点前接了**反推节点**（如 Qwen-VL 反推）时同样隐藏
- **图像缩放**：检测 `ImageResize+` 类节点，可直接在面板输入宽高，同步调整 PS 画布像素（以画布中点为原点）
- **外补画板（扩图）**：左 / 上 / 右 / 下补边 + 羽化，直接改 PS 画布
- **重绘幅度（denoise）**：命中「图像重绘 / 洗图 / 图像洗图 / 重绘洗图」类工作流时出现，数值写入采样器降噪，或沿接线写到 Scheduler / 数值输入节点
- **Multiangle Camera**：检测到该节点时显示相机位置面板（水平 / 垂直角度、缩放距离），数值直连节点，不做换算
- **遮罩画笔**：在 PS 画布上涂抹需要重绘的区域，作为遮罩上传；支持五色（红 / 绿 / 蓝 / 白 / 黑）、笔刷大小记忆、载入当前画面、清除遮罩
- 「高清 / 高清放大 / 放大」类工作流自动隐藏遮罩画笔
- 参考图 / 参考视频 / 分辨率（宽高比、百万像素）选择

### 实时绘画
- 选择画布类工作流，启动后 PS 里的绘制实时同步到 ComfyUI，确认后回传 PS
- 与「本地工作流」各自独立的图像缩放设置（默认像素开关、宽高互不影响）
- 取消「默认像素」时图像缩放节点参与运算；启用时旁路缩放节点、宽高锁定

### ComfyUI 管理
- **一键启动 / 结束 ComfyUI**：按目录识别整合包（`python\pythonw.exe` + `ComfyUI`）与桌面版（`ComfyUI.exe`）
- 目录自动识别：从运行中的进程、工作流目录、盘符扫描反推；手填目录即时校验，日志显示「检测到 ComfyUI / 该目录没有发现 ComfyUI」
- 启动后自动检索服务地址（日志里的 `To see the GUI go to:` + 常见端口），无需手填地址
- 连接状态实时显示（已连接 · 地址 / 未连接），3 秒轮询 + 面板恢复可见立即刷新
- 统计并展示 `input` / `output` 文件数与占用，一键清理

### 其他
- **API 接口**标签页：通用图像 API（地址 / Key / 模型 / 额度）与 Gemini 兼容异步通道，可从 PS 直接发提示词出图
- **PS 脚本**：内置 100+ 常用脚本（导出格式、图层管理、文档画布、文字排版、修图滤镜、选区蒙版、颜色调整、智能对象等），面板内直接执行
- 主题（默认 / 太空蓝 / 黑色 / 灰色 / 白色 / 自定义）与字体设置
- **可选 CPU 温度监测**：设置面板点击「启用 CPU 温度监测」后按需下载开源组件 LibreHardwareMonitor 到用户目录，经管理员授权后仅在本机读取 CPU 温度并显示顶部 CPU° 圆环；默认不启用、不预装任何驱动，可随时停用并清理自启动项
- 面板名称、头像可自定义，全部写入磁盘持久化（`%APPDATA%\comfyui-ps-panel\`），重启或清理后不丢
- 提示词输入框提供「编辑」按钮，用系统记事本编辑以规避 CEP 输入法候选框不跟随的问题

---

## 环境要求

| 项目 | 要求 |
|------|------|
| Photoshop | 2020 (21.0) 及以上，CEP 9+ |
| 系统 | Windows 10 / 11（主要验证平台）；macOS 可参考安装路径，未做完整验证 |
| ComfyUI | 整合包（portable）或桌面版（Desktop），需允许跨域（`--enable-cors`） |
| Node | 无需单独安装，使用 CEP 内置 Node（manifest 已开启 `--enable-nodejs`） |

---

## 安装

### 一键安装（Windows，推荐）

下载或克隆本仓库后，双击 `install.bat`，或在仓库目录执行：

```powershell
.\install.ps1
```

脚本依次完成：写入 CEP 调试模式（`HKCU\Software\Adobe\CSXS.6 ~ 14`，无需管理员）→ 直接覆盖复制面板到 `%APPDATA%\Adobe\CEP\extensions\comfyui-ps-panel`（排除 `.git`，不备份旧版本）→ 校验关键文件。完成后**完全退出并重启 Photoshop**。

| 命令 | 作用 |
|------|------|
| `.\install.ps1` | 安装 / 升级到最新代码 |
| `.\install.ps1 -DryRun` | 只打印计划，不写入任何东西 |
| `.\install.ps1 -Uninstall` | 卸载面板，保留主题 / 头像 / 设置 |
| `.\install.ps1 -Uninstall -PurgeUserData` | 卸载并清空用户数据 |
| `.\install.ps1 -ExtensionsDir "D:\CEP\extensions"` | 装到指定扩展目录 |

macOS（脚本同样适用，`defaults` + `rsync`）：

```bash
chmod +x install.sh
./install.sh              # 安装 / 升级
./install.sh --uninstall  # 卸载
```

### 手动安装

1. 启用 CEP 开发模式（未签名扩展必需）：

   **Windows**：双击导入 `enable_cep_debug.reg`，或手动给 `HKCU\Software\Adobe\CSXS.9`（以及 10 / 11 / 12）添加字符串值 `PlayerDebugMode = 1`。

   **macOS**：
   ```bash
   for v in 9 10 11 12; do defaults write com.adobe.CSXS.$v PlayerDebugMode 1; done
   ```

2. 复制面板到 CEP 扩展目录：

   ```
   Windows: %APPDATA%\Adobe\CEP\extensions\comfyui-ps-panel
   macOS:   ~/Library/Application Support/Adobe/CEP/extensions/comfyui-ps-panel
   ```

3. **完全退出并重启 Photoshop** → 菜单「窗口 → 扩展（增效工具）→ ComfyUI ↔ PS 桥接」。

详细步骤与排错见 [docs/INSTALL.md](docs/INSTALL.md)。

---

## 快速开始

1. **设置 ComfyUI 目录**：在「本地 ComfyUI 目录」填入整合包根目录（例如 `D:\AI\ComfyUI`，即包含 `python\` 与 `ComfyUI\` 的那一层），或桌面版安装根目录；点 🔄 可自动检测。
2. **启动或连接 ComfyUI**：点「启动 ComfyUI」由面板拉起；如果已在外部启动，确保带 `--enable-cors`，面板会自动检索地址并显示「已连接」。
3. **选工作流**：确认工作流目录（默认指向 ComfyUI 的 `user\default\workflows`），刷新后选择工作流。
4. **选参数**：按需填写提示词、相机位置、重绘幅度、图像缩放、遮罩等；面板只显示当前工作流支持的项。
5. **选取图与回写方式**，点「运行」；完成后结果自动回到 PS。

> 面板内「使用说明」标签页有按功能分段的操作说明。

---

## 工作流适配规则

面板读取的是 ComfyUI 的 **UI 工作流 JSON**（不是 API 导出文件），提交前自动转换，并对以下节点做特殊处理：

| 能力 | 识别方式 |
|------|----------|
| 提示词 | 文本编码类节点（`CLIPTextEncode` 等）；前接反推节点时隐藏输入 |
| 取图 / 结果 | 第一个图像输入节点、输出 / 保存类节点 |
| 图像缩放 | 最终输出直取的 `ImageResize+` 类节点，按标签页分别记忆 |
| 重绘幅度 | 工作流名命中「图像重绘 / 洗图 / 图像洗图 / 重绘洗图」时显示，写 denoise 或沿接线写入 Scheduler / 数值节点 |
| 相机 | `Multiangle Camera` 节点，水平 / 垂直角、缩放距离直写 |
| 遮罩 | 工作流的遮罩输入；「高清 / 放大」类工作流隐藏画笔 |
| 视频 | 加载视频节点 + 分辨率（宽高比 / 百万像素） |

工作流本身需要的模型、自定义节点请先在 ComfyUI 里装好并确保能跑通。

---

## 目录结构

```
comfyui-ps-panel/
├─ CSXS/manifest.xml     扩展注册（CEP 9，开启 Node / mixed-context）
├─ index.html            面板界面
├─ css/style.css         样式与主题
├─ js/
│  ├─ main.js            面板逻辑（工作流、遮罩、缩放、启动/结束、状态）
│  ├─ comfyui.js         ComfyUI HTTP 客户端（上传 / 提交 / 轮询 / 下载）
│  ├─ graph2api.js       UI 工作流 → API 格式（虚拟节点内联、节点识别）
│  └─ cep-api.js         ExtendScript 桥 + 本地文件读写
├─ host/script.jsx       PS 取图 / 改画布 / 头像选择等 ExtendScript
├─ ps-scripts/           内置 PS 脚本库（按分类）
├─ img/、icons/          面板素材
└─ docs/                 安装与排错文档
```

运行数据（设置、头像、诊断日志）写在 `%APPDATA%\comfyui-ps-panel\`，不进入仓库。

---

## 常见问题

**找不到面板**：确认已启用 CEP 调试模式、扩展目录正确、PS 完全重启（不是只关文档）。

**连接不上 ComfyUI**：确认服务已启动；外部启动时加 `--enable-cors`；看状态栏是否显示「已连接 · 地址」。离线时日志会给出探测过程。

**启动 ComfyUI 失败**：目录必须是整合包根（含 `python\pythonw.exe` 与 `ComfyUI\`）或桌面版根（含 `ComfyUI.exe`）。手填后看日志是否提示「检测到 ComfyUI」。

**结束 ComfyUI 没反应**：面板会同时匹配 `python.exe` / `pythonw.exe` 与桌面版进程，并按命令行兜底；日志会给出「结束 N 个进程」或「没有找到」。

**提示 missing_node_type（如 PrimitiveNode）**：说明提交时虚拟节点没被内联。确认使用仓库最新 `js/graph2api.js`，并在面板里重新刷新工作流。

**输入法候选框不跟随光标**：CEP 硬限制。用提示词旁的「编辑」按钮调系统记事本输入，保存后自动回填。

排错时优先看 `%APPDATA%\comfyui-ps-panel\diag.log`（超过 256KB 自动轮换）。

---

## 开发

- 面板是纯前端 + CEP Node，无构建步骤；改完 `js/`、`index.html`、`css/` 后**关闭面板窗口重开**即可生效（`host/script.jsx` 与 `manifest.xml` 改动需完全退出 PS）。
- 语法检查：`node --check js/main.js`（其它 JS 同理）。
- 提交前请确认没有把个人路径、`diag.log`、`prefs.json`、API Key 带进仓库（`.gitignore` 已覆盖主要项）。

---

## 许可证

[MIT](LICENSE) © 2026 笛风

---

## English

A Photoshop CEP panel that bridges Photoshop and a local ComfyUI instance: capture from PS, run your existing workflows, and write results back — with prompt / denoise / resize / mask / camera controls, live painting, and one-click ComfyUI start/stop with automatic directory and endpoint detection.

See [README.en.md](README.en.md) for details.
