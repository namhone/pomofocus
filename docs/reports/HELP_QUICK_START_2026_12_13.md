# Help quick start — 13/12/2026

Branch: `codex/help-quick-start` in the dedicated `e8c5/Pomodoro` worktree.

## Change

- Added “Bắt đầu trong 1 phút” before keyboard shortcuts on `/help`.
- Four steps cover Workspace, starting a focus session, finding tasks and finding audio. Desktop and Android labels were checked against their existing components.
- Reused the router `Link` for `/app` and `/download`. Explained the mobile web portal rather than bypassing the platform guard.
- Native links, visible keyboard focus, 44px touch targets, semantic ordered list, opaque monochrome surface; no new effects or persisted state.
- Product files: `src/components/HelpView.tsx`, `src/components/HelpQuickStart.tsx`.
- Tests: `tests/unit/helpQuickStart.test.tsx`, `tests/e2e/helpQuickStart.spec.ts`.

## Verification

- `npm run type-check`: PASS.
- `npm run build`: PASS, including `dist/sw.js`. Existing chunk-size, mixed-import and browser-external crypto warnings remain.
- `npm test -- tests/unit/helpQuickStart.test.tsx`: 3/3 PASS (ordered guide and real router navigation).
- `git diff --check`: PASS.
- Production preview browser verification: 2/2 PASS, Chrome 1440×900 and mobile web with Pixel 7 user agent at 390×844. Entry point: `/help`.
- Tab / Shift+Tab / Enter navigation and visible focus: PASS. Both new links are at least 44×44px. No horizontal overflow at either width.
- Axe scan of the new section: 0 violations at both widths (not a full-page accessibility certification).
- Desktop: Workspace entry, start/pause timer, find Tasks, open Audio and its ambient tab/volume control: PASS. Mobile: Workspace portal and download page: PASS. No real task was created or remote audio played.
- Viewed desktop and mobile screenshots, including keyboard focus and mobile initial view. Images are under `test-results/help-quick-start/` (ignored local artifacts).
- Initial dev-server run: mobile passed; desktop timed out during initial page load. Switched to the completed production build and `domcontentloaded`; both cases then passed together.

## UI pre-flight

1. Layout/collisions: new section is in normal document flow; desktop/mobile screenshots show no overlap in the section. Shared headers/dock were not modified.
2. Mobile 390×844: no horizontal overflow; links meet 44px targets; guide and actions reachable by scrolling and keyboard.
3. State singularity: section adds no header, menu or visibility state.
4. Cloud-first: no persistence changes. Live multi-device sync not tested.
5. Founder: no entitlement or promotional changes. Real Founder login not tested.

## Limits and scope

- No real account, Cloud sync, Founder entitlement, Android device or screen reader session was used. This section does not change those paths.
- No edits to Workspace, timer, widgets, stores, Stats, home page, PRO, Credits or promotional copy.
- No push, merge or deployment.
- The worktree initially lacked dependencies. Registry installation did not complete; dependencies were copied from the same repository's existing local installation. No package manifest or lockfile changed.
