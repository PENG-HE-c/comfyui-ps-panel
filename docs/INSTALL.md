# 安装与排错

> 适用于 Windows 为主；macOS 路径一并给出，但未做完整验证。

## 0. 一键安装脚本（推荐）

- **Windows**：双击 `install.bat`，或执行 `.\install.ps1`。
  脚本自动完成第 2、3 步（CEP 调试模式 + 复制面板），并把旧版本备份到 `%APPDATA%\comfyui-ps-panel\backup\`；不需要管理员权限。
  - `-Uninstall` 卸载（保留用户数据）；`-Uninstall -PurgeUserData` 连用户数据一起清
  - `-DryRun` 只打印计划；`-ExtensionsDir <目录>` 指定位置；`-NoBackup` 覆盖时不备份
- **macOS**：`chmod +x install.sh && ./install.sh`（`--uninstall` / `--dry-run` / `--dest <目录>`）

脚本跑完仍需按第 4 步**完全重启 Photoshop**。下面的手动步骤可用于排查脚本没生效的情况。

## 1. 环境检查

- Photoshop 2020 (21.0) 或更新版本（CEP 9+）
- ComfyUI：整合包（portable）或桌面版（Desktop），能正常出图
- 面板使用 CEP 内置 Node，无需额外安装运行时

## 2. 启用 CEP 开发模式

未签名的 CEP 扩展必须开启调试模式，否则 PS 里不会出现面板。

### Windows

方法一：双击仓库根目录的 `enable_cep_debug.reg`（覆盖 CSXS.6 ~ CSXS.14）。

方法二：手动写注册表（管理员权限非必需，HKCU 即可）：

```powershell
foreach ($v in 9,10,11,12) {
  New-Item -Path "HKCU:\Software\Adobe\CSXS.$v" -Force | Out-Null
  Set-ItemProperty -Path "HKCU:\Software\Adobe\CSXS.$v" -Name PlayerDebugMode -Value "1" -Type String
}
```

### macOS

```bash
for v in 9 10 11 12; do defaults write com.adobe.CSXS.$v PlayerDebugMode 1; done
```

## 3. 复制面板

```
Windows: %APPDATA%\Adobe\CEP\extensions\comfyui-ps-panel
macOS:   ~/Library/Application Support/Adobe/CEP/extensions/comfyui-ps-panel
```

目录名可自定义，但里面必须直接是 `CSXS/`、`index.html`、`js/` 等文件（不要多套一层同名文件夹）。

```powershell
# Windows 示例
$dst = "$env:APPDATA\Adobe\CEP\extensions\comfyui-ps-panel"
New-Item -ItemType Directory -Force -Path $dst | Out-Null
Copy-Item -Path .\comfyui-ps-panel\* -Destination $dst -Recurse -Force
```

## 4. 重启 Photoshop

**完全退出** PS（任务管理器里确认 `Photoshop.exe` 已结束）再打开，菜单：

```
窗口 → 扩展（部分版本叫“增效工具”）→ ComfyUI ↔ PS 桥接
```

## 5. 配置 ComfyUI

1. 面板「本地 ComfyUI 目录」填写：
   - 整合包根：同时包含 `python\pythonw.exe` 与 `ComfyUI\` 的那一层
   - 桌面版根：包含 `ComfyUI.exe` 的那一层
   - 不确定就点 🔄 让面板自动检测
2. 点「启动 ComfyUI」（面板按目录拉起并自动等待服务就绪），或自己启动：

   ```bat
   python main.py --enable-cors --disable-auto-launch
   ```

3. 启动完成后面板自动检索地址（读取 ComfyUI 日志里的 `To see the GUI go to:`，再回退到 8188/8189 等常见端口），状态显示「本地ComfyUI已连接 · 地址」。

## 6. 常见问题

### 面板不出现

1. 注册表 / defaults 是否真的写入（`PlayerDebugMode` 是**字符串** `"1"`）
2. 扩展目录层级是否正确
3. 是否完全重启 PS
4. 菜单在不同版本可能位于「窗口 → 扩展」或「窗口 → 增效工具」

### 状态一直「未连接」

- 服务是否真的在跑：浏览器打开 `http://127.0.0.1:8188` 看是否出界面
- 外部启动是否加了 `--enable-cors`
- 看 `%APPDATA%\comfyui-ps-panel\diag.log` 里 `status#N ok/offline` 记录
- 若 ComfyUI 跑在非默认端口，面板会在日志/常见端口里检索；仍找不到时可在隐藏的 `#server`（运行时状态）通过启动流程刷新

### 启动 ComfyUI 失败

- 目录要填“根”：整合包必须有 `python\pythonw.exe`（或用 `python.exe` 启动的变体）与 `ComfyUI\`
- 桌面版必须有 `ComfyUI.exe` 或 `resources\ComfyUI\main.py`
- 手填目录后看日志：「✓ 检测到 ComfyUI」或「→ 实际根目录：…」

### 结束 ComfyUI 没反应

面板同时匹配 `python.exe` / `pythonw.exe`（按安装目录前缀 + 命令行含 `main.py` 兜底）与桌面版 `ComfyUI.exe`；日志会给出「结束 N 个进程」或「没有找到」。

### 提交报 `missing_node_type`（如 PrimitiveNode）

工作流里的虚拟节点没有被内联。更新到仓库最新 `js/graph2api.js`，并在面板里刷新工作流后重试。

### 提示词输入法候选框不跟随

CEP 9 的硬限制，滚动容器与 CEF 参数都无法解决。使用提示词旁的「编辑」按钮，用记事本输入后保存回填。

### 面板读写文件失败

确认 `CSXS/manifest.xml` 的 `CEFCommandLine` 保留了：

```xml
<Parameter>--enable-nodejs</Parameter>
<Parameter>--mixed-context</Parameter>
```

## 7. 卸载

推荐：`.\install.ps1 -Uninstall`（macOS 用 `./install.sh --uninstall`）。

手动：删除 `%APPDATA%\Adobe\CEP\extensions\comfyui-ps-panel`（以及可选的 `%APPDATA%\comfyui-ps-panel` 用户数据目录），重启 PS。用户数据目录存放主题、头像、设置与 `diag.log`，删除后这些自定义会丢失。
