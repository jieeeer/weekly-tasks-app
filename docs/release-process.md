# 更新公告发布流程

应用内更新公告只展示用户可以直接看到、操作或感知的变化。框架、架构、安全实现、依赖、构建与测试流程等内容保留在仓库记录中，不进入应用公告。

## 分类规则

| 变更 | 写入位置 | 公告表达示例 |
| --- | --- | --- |
| 新增可操作功能 | `publicNotes` | 新增宠物信息面板 |
| 用户可感知的优化 | `publicNotes` | 宠物功能气泡靠近宠物显示 |
| 影响用户的缺陷修复 | `publicNotes` | 修复导入文件时界面卡死的问题 |
| 框架、架构或重构 | `internalChanges` | 不进入公告 |
| 安全实现、权限模型 | `internalChanges` | 不进入公告 |
| 依赖、打包、构建、测试 | `internalChanges` | 不进入公告 |

公告描述结果，不描述实现。例如应写“修复导入文件时界面卡死的问题”，不要写“重构 IPC 文件选择桥接层”。

## 发布步骤

1. 更新 `package.json` 与打包工作区的版本号。
2. 复制 `release-notes/template.json` 为 `release-notes/v<version>.json`。
3. 将用户可感知变化写入 `publicNotes`，内部事项写入 `internalChanges`。应用公告最多 8 条。
4. 同步打包工作区：`npm run sync:gitee-assets`。
5. 执行发布门禁：`npm run release:check`。
6. 预览最终公告：`npm run release:notes:render`。结果写入 `artifacts/release-notes-v<version>.md`，其中不会包含 `internalChanges`。
7. 完成打包和产物校验后，通过受控脚本发布 GitHub Release：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/publish-github-release.ps1 `
  -Asset '<app.asar path>','<installer path>' `
  -WhatIf
```

确认预览无误后移除 `-WhatIf`。脚本会再次执行发布门禁，并强制使用生成的公开公告正文，不能手工混入内部变更。

## 自动门禁

`release:check` 会阻止以下情况进入发布：

- 公告版本与 `package.json` 不一致；
- `publicNotes` 为空或超过 8 条；
- 用户公告包含框架、架构、重构、IPC、构建流程等内部实现词汇；
- 公告条目重复、包含 Markdown 标记或超过 80 个字符；
- 主源码与打包工作区未同步；
- 公告解析和生成测试失败。

发布正文保持普通 Markdown 列表格式，以兼容尚未支持公告边界标记的旧客户端。结构化清单与发布脚本已经保证正文只包含公开公告，不依赖客户端过滤内部内容。
