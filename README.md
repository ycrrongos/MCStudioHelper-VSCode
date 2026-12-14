# MC Studio Helper for VS Code（MC Studio 助手）

<img src="https://img.shields.io/badge/license-MIT-green" alt="License">

网易我的世界中国版（Minecraft 中国版）组件开发与调试插件的 **VS Code 完整移植版**，完整移植自 [TartaricAcid/MCStudioHelper](https://github.com/TartaricAcid/MCStudioHelper)（PyCharm 插件）。

> 注意：本插件与网易官方无任何从属关系，仅供个人学习与开发使用。

## 功能特性（与原版完整对齐）

| 功能模块 | 说明 |
|---|---|
| **一键运行网易开发者游戏** | 自动扫描全盘 `MCStudioDownload\game\MinecraftPE_Netease\*\Minecraft.Windows.exe`，自动生成 `launch_config.cppconfig` 与世界清单并启动游戏 |
| **自动符号链接 + UAC 提权** | 自动清理旧链接并将当前项目与额外组件目录软链至 `behavior_packs` / `resource_packs`；Windows 权限不足时自动回退 NTFS Junction 或通过 PowerShell UAC 批量提权创建 |
| **纯 TypeScript 基岩版 NBT 编辑** | 无需外部依赖，直接读写基岩版小端 `level.dat`（支持游戏模式、超平坦/默认世界、世界种子、作弊、死亡不掉落、昼夜循环、天气变化） |
| **存档管理** | 支持在侧边栏一键打开当前测试存档目录、移至回收站、或重新生成新存档 |
| **彩色日志过滤** | 独立 VS Code 伪终端输出，支持 `默认`（过滤引擎 INFO 噪声，高亮 Python 与 `[ERROR][Engine]` 报错）与 `全部` 两种日志等级 |
| **报错行点击跳转** | 自动识别终端中的 Python 堆栈（`File "pkg.mod", line N`）与引擎 JSON 报错（`[ERROR][Engine] ... *.json Line N, Column M`），Ctrl+点击直达源码对应行 |
| **脚本热重载（按键 + IPC）** | 内置 MCDK / QuModLibs 调试模组，支持游戏内按 `R` 热重载脚本、按小键盘 `0` 重载世界，也支持直接在 VS Code 状态栏/侧边栏点击 **脚本热重载** 通过 IPC 触发 |
| **DAP 断点调试** | 自动检测启动器版本（`>= 3.7.0.222545`），启动时注入 `debug_ip=127.0.0.1 debug_port=5678`，并可一键自动附加 VS Code Python 调试器（`debugpy`） |

## 快速开始

### 1. 本地编译与打包

```bash
npm install
npm run compile
# 打包为 .vsix 安装包
npm run package
```

### 2. 在 VS Code 中使用

1. 打开包含有效 `manifest.json` 的网易我的世界组件项目目录。
2. 点击左侧活动栏的 **MC Studio Helper** 图标，确认或浏览选择 `Minecraft.Windows.exe` 路径。
3. 点击 **运行游戏** 或 **运行并调试**（也可在 `.vscode/launch.json` 中添加 `"type": "mcstudio-helper"` 后直接按 `F5`）。

> 断点调试需安装 VS Code 官方 [Python Debugger (debugpy)](https://marketplace.visualstudio.com/items?itemName=ms-python.debugpy) 扩展，且网易开发者启动器版本需 `>= 3.7.0.222545`。

## 鸣谢

- 原版 PyCharm 插件：[TartaricAcid / MCStudioHelper](https://github.com/TartaricAcid/MCStudioHelper)
- 内置调试模组参考：[GitHub-Zero123 / MCDevTool](https://github.com/GitHub-Zero123/MCDevTool)（BSD 3-Clause）
- 插件图标作者：盐酸棒冰

## 许可证

本项目基于 [MIT License](./LICENSE) 开源。
