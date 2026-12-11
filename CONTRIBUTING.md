# 参与贡献

感谢你愿意改进这个面板。提交前请先看下面几条，能省很多来回。

## 提 Issue

- 先说清 **Photoshop 版本、ComfyUI 形态（整合包 / 桌面版）、Windows 版本**
- 附上复现步骤：用的哪个工作流、点了哪个按钮、期望结果与实际结果
- 如果涉及连接/启停状态，附 `%APPDATA%\comfyui-ps-panel\diag.log` 最后 30 行
- 如果涉及工作流报错，附面板日志里的完整 JSON 错误（含 `class_type` 与节点 ID）

## 提 PR

1. 只改与问题相关的文件，别顺手格式化整个 `main.js`
2. `js/main.js` 必须保持 **UTF-8 无 BOM**（首 3 字节 `47,47,32`），否则 CEP 可能不加载
3. 提交前跑一遍语法检查：

   ```bash
   node --check js/main.js
   node --check js/comfyui.js
   node --check js/graph2api.js
   node --check js/cep-api.js
   ```

4. 涉及 `host/script.jsx` 的改动，请说明已在哪个 PS 版本实测（该文件改动需要完全重启 PS）
5. 不要提交个人数据：`diag.log`、`prefs.json`、`profile.json`、`avatar.*`、API Key、本机绝对路径

## 代码约定

- 面板逻辑集中在 `js/main.js`，节点识别与工作流转换在 `js/graph2api.js`
- 新增用户可见文案用中文，日志行以 `→ / ✓ / ✗` 开头保持现有风格
- 状态类 UI 只反映真实探测结果，不要用本地校验结论直接覆盖连接状态

## 提交信息

建议 Conventional Commits 风格，例如：

```
fix(status): 结束 ComfyUI 后立即刷新连接状态
feat(camera): 支持 Multiangle Camera 角度直写
docs: 补充桌面版安装说明
```
