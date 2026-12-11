#!/usr/bin/env bash
# 安装 / 卸载 ComfyUI ↔ Photoshop CEP 面板（macOS）
# 用法：
#   ./install.sh                  安装（脚本所在目录作为面板源）
#   ./install.sh --uninstall      卸载面板（保留用户数据）
#   ./install.sh --dry-run        只打印计划
#   ./install.sh --dest <dir>     指定扩展目录
set -euo pipefail

BUNDLE="comfyui-ps-panel"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/$BUNDLE"
UNINSTALL=0
DRYRUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --uninstall) UNINSTALL=1; shift ;;
    --dry-run)   DRYRUN=1; shift ;;
    --dest)      DEST="$2/$BUNDLE"; shift 2 ;;
    -h|--help)
      sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

echo
echo "ComfyUI <-> Photoshop 面板 安装脚本 (macOS)"
echo "----------------------------------------"
echo "  源目录  : $SRC"
echo "  目标目录: $DEST"
if [ "$DRYRUN" -eq 1 ]; then
  echo "  DRY-RUN：只显示计划，不修改任何东西"
fi
echo

if [ "$UNINSTALL" -eq 1 ]; then
  if [ -d "$DEST" ]; then
    if [ "$DRYRUN" -eq 1 ]; then
      echo "  (dry-run) 将删除 $DEST"
    else
      rm -rf "$DEST"
      echo "  [OK] 已删除扩展目录：$DEST"
    fi
  else
    echo "  [!]  扩展目录不存在：$DEST"
  fi
  echo
  echo "用户数据（主题 / 头像 / 设置）保留在 ComfyUI 面板的用户目录中，可手动删除。"
  echo "完成。建议完全退出并重新打开 Photoshop。"
  exit 0
fi

if [ ! -f "$SRC/CSXS/manifest.xml" ]; then
  echo "源目录不是完整的插件：找不到 CSXS/manifest.xml" >&2
  echo "请把脚本放在仓库根目录。" >&2
  exit 1
fi

echo "==> 启用 CEP 调试模式（com.adobe.CSXS.6 ~ 14）"
if [ "$DRYRUN" -eq 1 ]; then
  echo "       (dry-run) 将写入 PlayerDebugMode = 1"
else
  for v in {6..14}; do
    defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1
  done
  echo "  [OK] PlayerDebugMode 已写入"
fi

echo "==> 复制面板到 CEP 扩展目录"
if [ "$DRYRUN" -eq 1 ]; then
  echo "       (dry-run) 将把 $SRC 复制到 $DEST（排除 .git）"
else
  mkdir -p "$(dirname "$DEST")"
  if [ -d "$DEST" ]; then
    BACKUP="$HOME/Library/Application Support/comfyui-ps-panel/backup/extension-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$(dirname "$BACKUP")"
    cp -R "$DEST" "$BACKUP"
    echo "  [OK] 旧版本已备份：$BACKUP"
    rm -rf "$DEST"
  fi
  mkdir -p "$DEST"
  rsync -a --exclude ".git" "$SRC/" "$DEST/"
  echo "  [OK] 面板文件已就位"
fi

echo "==> 校验安装结果"
if [ "$DRYRUN" -eq 0 ]; then
  for f in "CSXS/manifest.xml" "index.html" "js/main.js"; do
    [ -f "$DEST/$f" ] || { echo "安装不完整，缺少文件：$f" >&2; exit 1; }
  done
  echo "  [OK] 校验通过"
fi

echo
if pgrep -x "Adobe Photoshop" >/dev/null 2>&1 || pgrep -f "Adobe Photoshop" >/dev/null 2>&1; then
  echo "  [!]  检测到 Photoshop 正在运行：请完全退出后重新打开。"
else
  echo "      请打开 Photoshop，菜单：窗口 -> 扩展（部分版本叫「增效工具」）-> ComfyUI <-> PS 桥接"
fi
echo "安装完成。"
echo
echo "卸载：./install.sh --uninstall"
