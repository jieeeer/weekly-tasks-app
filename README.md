# Weekly Tasks Memo

Weekly Tasks Memo is an Electron desktop app with a weekly planning window and a desktop pet animation window.

## Project Layout

- `main.js`: Electron main process for windows, tray menu, shortcuts, updates, and pet sprite downloads.
- `weekly-tasks.html`: Main weekly plan UI and renderer script.
- `pet.html`: Desktop pet animation engine.
- `spritesheet.webp`: Default CodeNoNo pet spritesheet packaged with the app.
- `package.json`: Source workspace runtime configuration.
- `_gitee_assets_wt/`: Gitee assets/package workspace with build config, app icons, and non-default pet sprites.

## Common Commands

```powershell
npm start
npm run check
npm run sync:gitee-assets
```

`npm run check` verifies that mirrored core files are identical between the source workspace and `_gitee_assets_wt`.
`npm run sync:gitee-assets` copies `main.js`, `weekly-tasks.html`, `pet.html`, and `spritesheet.webp` into `_gitee_assets_wt`, then syncs the package version.

## Sensitive Configuration

Do not hard-code GitHub or Gitee tokens in source files. Use environment variables when private API access or higher rate limits are needed:

- `WEEKLY_TASKS_GITHUB_TOKEN`
- `WEEKLY_TASKS_GITEE_TOKEN`
- `WEEKLY_TASKS_PROXY_URL`
- `WEEKLY_TASKS_GITEE_ASSETS_REF`

The default repository is `jieeeer/weekly-tasks-app`; the default Gitee sprite branch is `update-assets-v<app version>`.
