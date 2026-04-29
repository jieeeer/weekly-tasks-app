# 长期记忆

## 项目架构关键点
- **Electron 打包路径**：`dist/周任务备忘录-win32-x64/resources/app/weekly-tasks.html` 是 exe 实际加载的文件
- **源码路径**：`c:\Users\Administrator\WorkBuddy\20260416104414\weekly-tasks.html`
- **每次修改源码后必须同步到 dist 目录**（Copy-Item -Force）

## 开发纪律
1. 修改完文件 → 同步到 dist → 验证语法 → 再交给用户
2. await 只能在 async 函数内使用，顶层代码必须包在 async IIFE 中
3. 不要假设用户运行的是源码版本，确认实际加载的是哪个文件

## 用户偏好
- 响应速度敏感，对反复无效修改会不耐烦
- 要求先分析再处理，处理完后检查，不要改了没反应
- UI 细节要求高（主题色协调、mac 风格、字体可视性）
