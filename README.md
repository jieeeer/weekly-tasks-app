# Weekly Tasks Memo

Weekly Tasks Memo is an Electron desktop app with a weekly planning window and a desktop pet animation window.

## Project Layout

- `main.js`: Electron main process for windows, tray menu, shortcuts, updates, and pet sprite downloads.
- `preload-main.js` / `preload-pet.js`: Whitelisted renderer APIs for the main and pet windows.
- `pet-catalog.js`: Shared pet metadata and supported animation states.
- `pet-controller.js`: Maps application events and direct interactions to prioritized pet intents.
- `pet-state-machine.js`: Cancels stale actions, arbitrates transient feedback, and restores the latest base state.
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
npm run test:pet-architecture
npm run release:check
npm run release:notes:render
```

`npm run check` verifies that mirrored core files are identical between the source workspace and `_gitee_assets_wt`.
`npm run sync:gitee-assets` copies the main/preload processes, shared pet modules, renderer files, and default spritesheet into `_gitee_assets_wt`, then syncs the package version.

Both renderer windows run with context isolation enabled and Node integration disabled. Pet selection, names, scale, and position are owned by the main process and stored in `pet-settings.json` under Electron's user-data directory. Existing renderer `localStorage` pet names and selection are migrated on first launch.

## Release Announcements

Release announcements are generated from `release-notes/v<version>.json`. Put user-visible behavior in `publicNotes` and implementation details in `internalChanges`; only `publicNotes` are rendered into the in-app announcement and GitHub Release body. Run `npm run release:check` before publishing and follow [docs/release-process.md](docs/release-process.md).

## Sensitive Configuration

Do not hard-code GitHub or Gitee tokens in source files. Use environment variables when private API access or higher rate limits are needed:

- `WEEKLY_TASKS_GITHUB_TOKEN`
- `WEEKLY_TASKS_GITEE_TOKEN`
- `WEEKLY_TASKS_PROXY_URL`
- `WEEKLY_TASKS_GITEE_ASSETS_REF`

The default repository is `jieeeer/weekly-tasks-app`; the default Gitee sprite branch is `update-assets-v<app version>`.
