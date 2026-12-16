# Infomaniak production deployment

Validated on 2026-11-08: isolated dependency installation and production build
through the Manager Builder, followed by a site execution-path switch.

## Latest deployment: 2026-12-16 (Market importance ratings)

- Deployed source: `origin/main` commit
  `919e843ab17caf29f5857caf327a1287d7ee940b`. Market sections show
  one to five importance stars after exhibition dates, with direct editing
  for administrators and editors; Market navigation labels were updated.
- Production Supabase migration
  `20261216140000_add_market_section_importance.sql` was applied and verified.
  The subsequent dry run reported no pending migrations.
- Active Manager path: `/artmuse-staging-20261216-market-ratings-919e843`.
  Previous path retained for rollback:
  `/artmuse-staging-20261215-invoice-c5d0e6e`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261216-PHQfFW/active-release.tar`,
  1,434,019,840 bytes. The five required entries were checked. Server,
  private local and company-share copies matched SHA256
  `96451546d2ede9f46afde8e19eeaaa017eb2115070fd7a0a9c8f4bee260dccf3`.
  With operator approval, only the 2026-12-14 share archive was removed;
  the share retains the 2026-12-15 and 2026-12-16 backups.
- Local validation passed: 121 test files / 1,236 tests in sequential
  execution, production build, TypeScript and targeted lint. The isolated
  Builder checked the source SHA and reported `STAGING_INSTALL_OK`,
  `STAGING_BUILD_OK` and `CANDIDATE_BUILD_CHECK_OK`. npm reported deprecation
  and install-script warnings. Automatic reinstallation was **No** and the
  wrapper ended with `exit 1`. No candidate port 3001 test was run.
- Node 24, `node server.js` and port 3000 were retained; the build command was
  restored to `true`, the execution path switched and the application
  restarted once. Manager logs reported the server ready on port 3000.
  HTTPS `/`, `/login` and `www` returned 200; the login content was not a
  maintenance page, and three static assets returned 200.
- The operator confirmed the refreshed Market title and stars display
  correctly. Direct star editing, other signed-in workflows and the served
  BUILD_ID comparison remain unverified. At the operator's explicit request,
  the shared Updates page was left unchanged. Retain the previous release and
  backup while monitoring logs for 24-48 hours.

## Previous deployment: 2026-12-15 (Pending invoice destination)

- Deployed source: `origin/main` commit
  `c5d0e6e0c894bd8af169d4cdb04fb7692540e2a6`. Acquired artworks whose buyer
  is cleared now enter the pending-invoice queue and home-page count, without
  a seven-day cutoff. Non-acquired artworks without a buyer stay excluded.
- Active Manager path: `/artmuse-staging-20261215-invoice-c5d0e6e`.
  Previous path retained for rollback:
  `/artmuse-staging-20261214-market-e301570`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261215-ght0Gv/active-release.tar`,
  1,433,415,680 bytes. Archive readability and all five required entries
  were checked. Server, private local and company-share copies matched SHA256
  `0ca20398921b09b5d320ffb7beaf8553af0d25c3b021928138872799422406d9`.
  With operator approval, only the 2026-12-12 share archive was removed;
  the share retains the 2026-12-14 and 2026-12-15 backups.
- Ten targeted regression tests and TypeScript passed in an isolated checkout.
  The Builder verified the exact source SHA and reported `STAGING_INSTALL_OK`,
  `STAGING_BUILD_OK` and `CANDIDATE_BUILD_CHECK_OK`. No error matches were
  found; npm reported dependency deprecation and install-script warnings.
  The copied environment matched the previous release and had mode `600`.
  Automatic reinstallation was **No** and the wrapper ended with `exit 1`.
- Node 24, `node server.js` and port 3000 were retained; build command restored
  to `true`. A missing final `e` in the initially entered Manager path caused
  a temporary maintenance page (HTTP 200). Correcting the path and restarting
  restored the application. Check the full path and actual response content,
  not only the HTTP status.
- HTTPS login on both domains serves BUILD_ID `DJyIy0R1fKCnsagZRPiLA`;
  its build manifest, CSS and JavaScript returned 200 with correct content
  types. The operator confirmed normal startup logs and Robert Morris's
  artwork appearing in the pending-invoice section.
- No database migration or candidate port 3001 test was run. At the operator's
  explicit request, the shared Updates page was left unchanged. Retain the
  previous release and backup while monitoring logs for 24-48 hours.

## Previous deployment: 2026-12-14 (Market categories and layout)

- Deployed source: `origin/main` commit
  `e3015709f0533b2bd674607cb7f98f2c1af04614`, cloned and built in
  `/srv/customer/artmuse-staging-20261214-market-e301570`. The Builder reported
  `STAGING_INSTALL_OK`, `STAGING_BUILD_OK` and `CANDIDATE_BUILD_CHECK_OK`.
  Automatic reinstallation was **No**, and the wrapper ended with `exit 1`.
- Market: Future sections grouped by start month and year, category colors,
  Museums / Foundations and Gallery categories, resource expansion after
  the dates, and sorting controls shown when expanded.
- The Gallery migration was applied separately to Supabase production before
  deployment. A pre-release dry run reported no pending migrations.
- Active Manager path: `/artmuse-staging-20261214-market-e301570`.
  Previous Manager path retained for rollback: `/artmuse-staging-20261212-Kq7mXd`.
- Previous release backup:
  `/srv/customer/artmuse-backup-20261214-ZNkMAe/active-release.tar`.
  Archive entries were verified and server, private local, and company share
  copies matched SHA256
  `9a59c4217e6c5d2ad266f5ae472ea8b9af9824e03c09ab7827c275c3e665ee90`.
  With operator approval, the 2026-12-11 share archive was removed; the share
  retains the 2026-12-12 and 2026-12-14 archives.
- Local release checks: 120 test files / 1222 tests passed, TypeScript passed,
  and ESLint reported 0 errors / 139 warnings. The local runtime was Node 20;
  the production Builder used the existing Node 24 configuration.
- The operator confirmed the Updates checklist, restored the build command to
  `true`, switched the path and restarted once. No candidate port 3001 test
  was run. HTTPS login on both domains and the new build manifest returned 200;
  served HTML contained BUILD_ID `jJ04O8Kh6nvgfc58u6VYy`. The operator
  confirmed connected checks and startup logs were satisfactory.
- Keep the previous release and backup while monitoring logs for 24-48 hours.

## Previous deployment: 2026-12-12 (Market Live/Online auctions and layout)

- Deployed source: `origin/main` at
  `c6133c7229fc8ca023d9a086caf9963375793d75`, cloned by the Builder into
  `/srv/customer/artmuse-staging-20261212-Kq7mXd` (`git rev-parse HEAD`
  matched). Checks before release under Node 24.14.1: TypeScript and ESLint
  clean, 120 test files / 1218 tests passed.
- Content: compact Market layout (Akzidenz Bold titles, 24 px buttons), Market
  draft cache, future-only section menu sorted by next date, Live/Online
  auction type with local start/end date and time, chronological sale order,
  calendar ordered by next sale, Shipments "Condition Report Héritier" field.
- Database: migrations `20261212190000`, `20261212203000` and
  `20261212210000` were applied to production before the code, each with the
  operator's explicit approval. `supabase db push --remote --skip-vault
  --dry-run` reported the remote database up to date just before the build.
- Active Manager path: `/artmuse-staging-20261212-Kq7mXd`.
  Active SSH path: `/srv/customer/artmuse-staging-20261212-Kq7mXd`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261212-hpqfir` (Node 24 release, Next.js 16.4.6).
- Backup of the previous release (server only, not copied locally or to the
  share): `/srv/customer/artmuse-backup-20261212b-RktC68/active-release.tar`,
  1,409,392,640 bytes, SHA256
  `db5f9ff6f1cb39abc1c4cff882681197514b0632fd6d817f4f3a047fb100c305`,
  required entries verified.
- Builder: `STAGING_INSTALL_OK` and `STAGING_BUILD_OK`, automatic reinstallation
  **No**, wrapper ended with `exit 1`. BUILD_ID `xTqFTyY-qEjhrcyz-Zd2v`,
  Next.js 16.4.6. `.env.production` copied from the previous release (mode
  `600`).
- Switch: build command restored to `true`, path changed, one restart. Node 24
  unchanged. `/`, `/login` and `www` returned 200, static assets returned 200
  and the served HTML carried the new BUILD_ID. Signed-in pages were not
  tested by the assistant; the operator validates them and watches logs for
  24-48 hours.

## Previous deployment: 2026-12-12 (Node 24 and Next.js 16.4.6)

- Deployed source: `origin/main` at `b339b66` plus commit `613b5ff`
  (`package.json` and `package-lock.json` only: Next.js and
  `eslint-config-next` 16.4.6). Source archive
  `artmuse-node24-613b5ff.tar`, 706 files, SHA256
  `0228C1E61B7FD3F6B96842728926BB33489842F7E2B3CCFD20FED430866D19CC`,
  matching locally and on the server. It excludes environment files,
  dependencies and build output. Pre-release checks under Node 24.14.1:
  TypeScript passed, ESLint 0 errors / 139 warnings, 118 test files / 1204
  tests passed. No database migration was required.
- Active Manager path: `/artmuse-staging-20261212-hpqfir`.
  Active SSH path: `/srv/customer/artmuse-staging-20261212-hpqfir`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261211-syMzsv` (its `node_modules` was restored from the
  backup, see the incident below). `/artmuse-staging-20261208-P6FFYL` is also
  still available.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261212-cxGr6R/active-release.tar`, SHA256
  `19729f847799f0cc5ce85cd1ef01450f31fb15b584f4f603ee9b412700a6cdc3`.
  Server, private local copy and company share copy matched. The share keeps
  the 2026-12-11 and 2026-12-12 backups; older ones were removed.
- Builder: `npm ci --include=dev` and `npm run build:prod` in the isolated
  release reported `STAGING_INSTALL_OK` and `STAGING_BUILD_OK`; automatic
  reinstallation was **No**, the wrapper ended with `exit 1`. BUILD_ID is
  `8ij3wUr9JwixR3NtnVbEY`, Next.js 16.4.6, with `sharp` and `puppeteer-core`
  installed. The production `.env.production` was copied (mode `600`) before
  the build because `NEXT_PUBLIC_*` values are frozen at build time.
- Switch: build command restored to `true`, execution path changed, one
  restart through the Manager. Node 24.22.3, `node server.js`, port 3000.
  `/`, `/login` and `www` returned 200 with `x-powered-by: Next.js`, static
  assets returned 200 and the served HTML carried the new BUILD_ID.
- The operator accepted the risk of not testing signed-in pages before the
  release and confirmed a single combined delivery (Node 24 and Next.js 16.4.6).
  At the operator's explicit request, the shared Updates page was left
  unchanged, as an exception to the release-notes checklist. Signed-in checks
  (sign-in, lists, factsheets, images, Excel, ZIP, PDF, thumbnails, valuation
  history) and a 24-48 hour log watch remain to be confirmed by the operator.
- **Incident (about 19 minutes, 17:28 to about 17:47 local time):** changing
  the Node version in Manager > Advanced > Node.js while the active release was
  selected made the Manager delete `node_modules` of the **active** release,
  announce a rebuild and put the site in maintenance. With the build command
  at `true` nothing was reinstalled and the app stopped with
  `Cannot find module 'next'`. Recovery: extract only `node_modules` from the
  backup tar (537 entries). Lesson: before changing the Node version, have a
  verified backup, expect an interruption, and be ready to restore
  `node_modules`. Do not cancel-and-retry blindly; the dialog lists the
  destructive effects.
- Keep the previous release and backup until the monitoring period ends.
  Supabase "Automatically expose new tables" on production is a separate
  change, not part of this deployment.

Never reinstall dependencies or rebuild in an active release directory.
Preserve the previous release and backup for rollback.

## Older deployment: 2026-12-11

- Deployed source: `main` at `a8be966` with valuation comparison changes
  from `15561c6`; Node 20 and Next.js 16.2.3 remain in use. The deployed
  source tree was `26368cbf977a147663e1ce729125a8649136e989`; this
  post-deployment documentation update is not in the source ZIP.
- Active Manager path: `/artmuse-staging-20261211-syMzsv`.
- Active SSH path: `/srv/customer/artmuse-staging-20261211-syMzsv`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261208-P6FFYL`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261211-bjXFxB/active-release.tar`.
  Archive readability and all five required entries were checked. The private
  local copy and company share copy matched server SHA256
  `680b2022ea235f3fa2b2c17e1a18be6ff6e0a11c4d5398978f069aa7c20d691e`.
  The share also retains the 2026-12-04 and 2026-12-08 backups; no older
  backup was removed during this deployment.
- Source archive: `artmuse-source-20261211.zip`, 537 files, verified on upload
  with SHA256 `12e9fd8457970cbc9e18099092b713086f05354784dcca7a2b87e69d454f22e9`.
  It excludes environment files, dependencies and build output.
- The operator performed Manager, SSH and SFTP steps. The copied environment
  file matched the previous release and had mode `600`. The isolated candidate
  retained `workerThreads: true`, `webpackBuildWorker: false` and `cpus: 1`.
- Builder installation and compilation reported `STAGING_INSTALL_OK`,
  `STAGING_BUILD_OK` and `CANDIDATE_BUILD_CHECK_OK`. Automatic reinstallation
  was **No**, wrappers ended with `exit 1`, and logs were private. The install
  reported nine warnings and no errors; the build log had no warning/error
  matches. BUILD_ID was `CgANDg9NYocmdBh-jvqwy`.
- No candidate smoke test on port 3001 was run, per standing instruction.
  At the operator's explicit request, the shared Updates page was left
  unchanged, as an exception to the release-notes checklist.
- With explicit operator approval, the build command was restored to `true`,
  the execution path was switched and the application was restarted once.
  Node 20, `node server.js` and port 3000 were retained. HTTPS `/login` and
  the new build manifest returned 200. The operator confirmed startup,
  sign-in, lists, filters, factsheets, images, valuation history and Excel.
  For Florac on 2025-08-31, all 66 displayed acquisition dates were on or
  before the selected date.
- Release checks: 118 test files / 1204 tests passed with four workers and
  15-second test timeouts; TypeScript passed and ESLint reported 0 errors /
  137 warnings. A concurrent initial test run had four timeouts. No database
  migration was required.

This directory is active production. Never reinstall dependencies or rebuild
there. Preserve the previous release and backup for rollback.

## Previous deployment: 2026-12-08

- Deployed source: the uncommitted `main` worktree based on `74aaf4c`, including
  latest-value prefilling and thousands separators, as-of valuation/insurance
  comparisons with five reference dates and an automatic latest-date default,
  the shared French report subtitle, report/Excel improvements, and shipment
  consolidation, packing and presentation refinements.
- Active Manager path: `/artmuse-staging-20261208-P6FFYL`.
- Active SSH path: `/srv/customer/artmuse-staging-20261208-P6FFYL`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261204-dHg5JC`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261208-KlKvQO/active-release.tar`.
  Archive readability and all five required entries were checked. The private
  local copy and the company share copy both matched server SHA256
  `6850000e4790da6db72e60ac93deb58012e153498518307b179e3e760e5607f2`.
  The share retains the 2026-12-04 and 2026-12-08 backups.
- Source archive: `artmuse-source-20261208.zip`, 537 files, 4,880,542 bytes,
  with matching local and uploaded SHA256
  `ff395d4410215ae3535c9e1822d078f07df413c20372ad1005ce17b841f1acdf`.
  The ZIP is retained in the release directory. It excludes environment files,
  dependencies and build output. Its generated `next-env.d.ts` uses the
  committed base version; the unrelated local generated change is preserved
  outside the release commit. Post-deployment documentation is not in the ZIP.
- The operator performed the Manager, SSH and SFTP steps with guidance after
  graphical command delivery proved unreliable. The copied environment file
  was verified as mode `600`; the isolated candidate retained
  `workerThreads: true`, `webpackBuildWorker: false` and `cpus: 1`.
- Isolated Builder installation and compilation reported `STAGING_INSTALL_OK`,
  `STAGING_BUILD_OK` and `CANDIDATE_BUILD_CHECK_OK`; `n2words` was present and
  BUILD_ID was `dReRH2aYHfnzdOSOggwI-`. Automatic reinstallation was **No**,
  wrappers ended with `exit 1`, and `umask 077` preceded log redirection.
  Installation reported dependency deprecation warnings; the build log had
  no warning/error matches. Logs are at
  `/srv/customer/artmuse-staging-20261208-P6FFYL-install.log` and
  `/srv/customer/artmuse-staging-20261208-P6FFYL-build.log`.
- Per standing instruction, no candidate smoke test on port 3001 was run.
  The operator confirmed review and saving of the English Updates section,
  reported Last updated as `12/08/2026`, and verified non-admin read-only access.
- With explicit operator approval, the build command was restored to `true`,
  the execution path was switched and the application was restarted once.
  Node 20, `node server.js` and port 3000 were retained; startup was reported
  ready. Independent HTTPS checks returned 200 for `/login`, the exact new
  build's JavaScript manifest and two correctly typed CSS/JavaScript assets.
  The operator confirmed sign-in, lists, filters, factsheets, images,
  navigation, Valuations/reports and Shipments with no issues.
- Release checks: 118 test files / 1202 tests passed, TypeScript passed and
  ESLint reported 0 errors / 137 warnings. Shipment migration
  `20261208153000_update_shipment_grouping_and_packing.sql` was applied
  separately before deployment; restoring the previous release does not
  revert database changes.

This directory is retained as the rollback target; do not reinstall or rebuild
in it.

## Previous deployment: 2026-12-04

- Deployed source: the uncommitted `main` worktree based on `3b0cff6`, including
  commission schedules, valuation and Excel improvements, shipment grouping,
  and Save/Delete styling. The exact deployed source ZIP is retained because
  subsequent documentation changes are not part of that archive.
- Active Manager path: `/artmuse-staging-20261204-dHg5JC`.
- Active SSH path: `/srv/customer/artmuse-staging-20261204-dHg5JC`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261201-c9irMs`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261204-nWg3Kp/active-release.tar`.
  Archive readability and all five required entries were checked. The private
  local copy and the company share copy both matched server SHA256
  `e702246741ad95302687acfe336519ea26679d79f0333afa20c28dadbf76102e`.
- Source archive: `artmuse-source-20261204.zip`, 536 files, with local, uploaded
  and company share SHA256
  `aafb47e4b9b0ad257b56aceb21cbb97bc5aa42bed82efd91aee4543113f2ec22`.
- Isolated Builder installation and compilation reported `STAGING_INSTALL_OK`,
  `STAGING_BUILD_OK` and `BUILD_ID_PRESENT` (BUILD_ID `wZihpPOsqeBMSbYjA2S32`).
  Automatic reinstallation was **No** and wrappers ended with `exit 1`.
  Installation reported dependency deprecation warnings; the build log contained
  no warnings or errors. Logs are at
  `/srv/customer/artmuse-staging-20261204-dHg5JC-install.log` and
  `/srv/customer/artmuse-staging-20261204-dHg5JC-build.log`.
- Per standing instruction, no candidate smoke test on port 3001 was run.
  The operator confirmed review and saving of the Updates page and non-admin
  read-only access; the saved timestamp was not independently verified.
- Node 20, `node server.js` and port 3000 were retained; the build command was
  restored to `true`. After switching the path and restarting once, Manager
  reported `Server ready on port 3000`; HTTPS `/login` and the candidate build
  manifest returned HTTP 200. The operator confirmed production sign-in, lists,
  filters, factsheet, images, navigation, Shipments, Commissions and Valuations.
- Release checks: 118 test files / 1173 tests passed, TypeScript passed and
  ESLint reported 0 errors. Commission and shipment migrations were applied
  separately before deployment; restoring the previous release does not revert
  database changes.

This directory was replaced as production by the 2026-12-08 release above.
It is retained as the rollback target; do not reinstall or rebuild in it.

## Previous deployment: 2026-12-01

- Deployed source: `main`, commit `6e78362` (clean worktree; `git archive HEAD`
  reproduces the release source), pushed to GitHub before packaging. Insurance
  value history (new table, backfill, entry-page corrections, factsheet latest
  valuation/insurance rows with History dialogs), valuations history Location
  column and acquisition date/insurance toggles, print-orientation unlock,
  Market section website links, Shipments rename with buyer display and
  status/acquisition sorting.
- Active Manager path: `/artmuse-staging-20261201-c9irMs`.
- Active SSH path: `/srv/customer/artmuse-staging-20261201-c9irMs`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261129b-v5t8c2`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261201-F0e3Zk/active-release.tar`, server
  SHA256
  `bf1374e05db79a8a0f1e45219a0084308307ac8a34d96d36df6702cba4e87df5`;
  archive readability and the five required entries were checked
  (`CRITICAL_COUNT=5`). The private off-server copy at
  `%USERPROFILE%\ArtMuse-private-backups\20261201\active-release.tar`
  matched that SHA256.
- Source archive: `artmuse-source-20261201.zip`, 514 tracked files from
  `git archive HEAD`, local and uploaded SHA256
  `9525e6ff2f314798d355983cd54d1c1a4ecbedbf5c127add8f41e6ca81a9b3ed`.
- Isolated Builder installation and compilation reported `STAGING_INSTALL_OK`,
  `STAGING_BUILD_OK` and `BUILD_ID_PRESENT` (BUILD_ID `0Khnk_N1XaGnCdx4LD6im`);
  `exceljs` present and Next.js 16.2.3 verified in the staging `node_modules`.
  Automatic reinstallation was **No** and preparation wrappers ended with
  `exit 1`. Logs are at
  `/srv/customer/artmuse-staging-20261201-c9irMs-install.log` and
  `...-build.log`. The Manager steps were executed through the operator's
  authenticated browser session shared with the assistant.
- Per standing instruction, no candidate smoke test on port 3001 was run.
- An Administrator saved the English release notes on
  Home > Management > Updates before the switch.
- Runtime retained: Node 20, `node server.js`, port 3000, build command reset
  to `true` before the switch. After the path switch and a single restart
  (`Server ready on port 3000`), public `/login` and the new build's
  `_buildManifest.js` returned HTTP 200.
- Release checks: 111 test files / 1101 tests passed; TypeScript and ESLint
  (0 errors) passed. Supabase migrations
  `20261201221500_create_artwork_insurance_values.sql` and
  `20261201224500_add_market_section_website.sql` were applied separately
  before deployment; restoring the previous release path does not revert them.

This directory is active production. Never reinstall dependencies or rebuild
there. Preserve the previous release and backup for rollback.

## Previous deployment: 2026-11-29 (second release)

- Deployed source: `main`, commit `ee72271` (clean worktree; `git archive HEAD`
  reproduces the release source). Valuations overhaul (owner/expert filters,
  preferred currency, history redesign, Excel export via the new `exceljs`
  dependency), Buyers premium admin menu entry, home dashboard and header
  navigation updates, and display-date helpers. This work was cherry-picked
  from the Node 24 test branch `deploy/node24-test` without its Next.js
  16.4.6 upgrade; production stays on Next.js 16.2.3 and Node 20.
- Active Manager path: `/artmuse-staging-20261129b-v5t8c2`.
- Active SSH path: `/srv/customer/artmuse-staging-20261129b-v5t8c2`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261129-k7m3q9`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261129b-w8n2p4/active-release.tar`, server
  SHA256
  `6f285ee2a61faca4a40f2e2bae0b87273e4ee7f90f7115f6113aa7634156dd5c`;
  archive readability and the five required entries were checked. The private
  off-server copy at `%USERPROFILE%\ArtMuse-private-backups\20261129b\`
  matched that SHA256.
- Source archive: `artmuse-source-20261129b.zip`, 507 tracked files from
  `git archive HEAD`, local and uploaded SHA256
  `ebd33ccb6bd4bfcd6d1d1b7a187a1f3f4e737a0083f2ce9222f507472b0a978c`.
- Isolated Builder installation (721 packages, 27 s) and compilation reported
  `STAGING_INSTALL_OK`, `STAGING_BUILD_OK` and `BUILD_ID_PRESENT`;
  `exceljs` present and Next.js 16.2.3 verified in the staging
  `node_modules`. Automatic reinstallation was **No** and preparation
  wrappers ended with `exit 1`. Logs are at
  `/srv/customer/artmuse-staging-20261129b-v5t8c2-install.log` and
  `...-build.log`.
- Per standing instruction, no candidate smoke test on port 3001 was run.
- An Administrator saved the English release notes on
  Home > Management > Updates before the switch, covering the valuations
  work and the earlier 29 November and 25 November changes.
- Runtime retained: Node 20, `node server.js`, port 3000, build command reset
  to `true` before the switch. After the path switch and a single restart,
  public `/login`, `/valuations` and the new build's `_buildManifest.js`
  returned HTTP 200. The user then verified the valuations workflows in the
  authenticated application and confirmed they work as expected.
- Release checks: 108 test files / 1072 tests passed; TypeScript and ESLint
  (0 errors) passed after clearing a stale `.next/types` cache generated by
  the test branch's Next.js 16.4.6. No new Supabase migration was required.

This directory was replaced as production by the 2026-12-01 release above.
It is retained as the rollback target; do not reinstall or rebuild in it.

## Previous deployment: 2026-11-29

- Deployed source: `main`, commit `34a7bc0` (clean worktree; `git archive HEAD`
  reproduces the release source). Rich-text notes formatting and the committed
  form of the 25 November Market auction-session changes.
- Active Manager path: `/artmuse-staging-20261129-k7m3q9` (staging directory
  renamed from its mktemp name before the Builder steps to avoid ambiguous
  characters in Manager fields).
- Active SSH path: `/srv/customer/artmuse-staging-20261129-k7m3q9`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261125-Zl3jF3`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261129-d5ylil/active-release.tar` (1.3 GiB);
  archive readability and the five required entries were checked. The private
  off-server copy at `%USERPROFILE%\ArtMuse-private-backups\20261129\`
  matched SHA256
  `6c53c548d4085bded79292857616f3d48fc421f33f7be150c2cfc8e3f10e589e`.
- Source archive: `artmuse-source-20261129.zip`, 663 tracked files from
  `git archive HEAD`, local and uploaded SHA256
  `55a3376e789ffcb882acb94d05d8030c55999ee1189e2f893d0043cd9402b2af`.
- Isolated Builder installation (645 packages, 28 s) and compilation reported
  `STAGING_INSTALL_OK`, `STAGING_BUILD_OK` and `BUILD_ID_PRESENT`. Automatic
  reinstallation was **No**, and preparation wrappers ended with `exit 1`.
  Installation warned about deprecated `uuid` and `glob`. Logs are at
  `/srv/customer/artmuse-staging-20261129-k7m3q9-install.log` and
  `...-build.log`.
- Per standing instruction, no candidate smoke test on port 3001 was run.
- An Administrator saved the English release notes on
  Home > Management > Updates before the switch, covering this release and
  the undocumented 25 November changes.
- Runtime retained: Node 20, `node server.js`, port 3000, build command reset
  to `true` before the switch. After the path switch and a single restart,
  public `/login` and the new build's `_buildManifest.js` (BUILD_ID checked
  from the release directory) returned HTTP 200.
- Release checks: 104 test files / 1029 tests passed; TypeScript and ESLint
  (0 errors) passed. No new Supabase migration was required: the only
  migration since the previous release
  (`20261125120000_add_market_auction_sessions.sql`) was already applied on
  25 November.
- The Manager/SSH work was performed through the authenticated Manager web
  console (browser) with the operator present; SFTP transfers used WinSCP
  with the password entered locally.

This directory is retained as the rollback target; do not reinstall or rebuild
in it.

## Previous deployment: 2026-11-25

- Deployed source: the uncommitted `main` worktree based on `65c5296`,
  including the new auction-session migration. The archive used the committed
  `next-env.d.ts`; retain the source ZIP because the commit alone does not
  reproduce the release.
- Active Manager path: `/artmuse-staging-20261125-Zl3jF3`.
- Active SSH path: `/srv/customer/artmuse-staging-20261125-Zl3jF3`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261124-gpW1PA`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261125-0z15Ak/active-release.tar`.
  The private off-server copy at
  `%USERPROFILE%\ArtMuse-private-backups\20261125\active-release.tar`
  matched SHA256
  `6fbb0937244d922315ada22c07be9f1ed19b6863944fa961c23cc55566090cdb`.
- Source archive: `artmuse-source-20261125.zip`, 494 files, local and uploaded
  SHA256
  `3edcfcac67044e75a62019ea0a42cb8146a491c60ea45e0e2d335c267e6a8f7b`.
- Isolated Builder installation and compilation reported `STAGING_INSTALL_OK`,
  `STAGING_BUILD_OK` and `BUILD_ID_PRESENT`. Automatic reinstallation was **No**,
  and preparation wrappers ended with `exit 1`. Installation warned about
  deprecated `uuid` and `glob`. Logs are in the backup directory as
  `candidate-install.log` and `candidate-build.log`.
- The user declined the candidate smoke test on port 3001. After the path was
  saved, the previous build was still served until the user restarted the
  application. Public `/login` and the candidate Market JavaScript bundle
  then returned HTTP 200. The user reported that startup logs and production
  sign-in and Market checks were OK.
- The user later clarified that the Updates page had not been updated for this
  release. Runtime retained: Node 20, `node server.js`, port 3000, build
  command `true`.
- Release checks: 103 test files / 1025 tests passed; TypeScript and targeted
  ESLint passed. Supabase migration
  `20261125120000_add_market_auction_sessions.sql` was applied separately;
  restoring the previous release path does not revert it.

This directory is retained as the rollback target; do not reinstall or rebuild
in it.

## Previous deployment: 2026-11-24

- Deployed source: `main`, commit `50e1037` (clean worktree; `git archive HEAD`
  reproduces the release source). Transport workflow overhaul, factsheet
  location/shipment changes and Viewer client visibility.
- Active Manager path: `/artmuse-staging-20261124-gpW1PA`.
- Active SSH path: `/srv/customer/artmuse-staging-20261124-gpW1PA`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261123-tO06WQ`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261124-9wYn8W/active-release.tar`,
  server SHA256
  `1fd7cd9ae2f59c14ed3dcc10ab9436b5854b580712587822594200de8cfcae54`.
  Archive readability and required environment, dependency and build entries
  were checked before proceeding. Confirming the off-server private copy at
  `%USERPROFILE%\ArtMuse-private-backups\20261124\active-release.tar` against
  that SHA256 remains a follow-up item.
- Source archive: `artmuse-worktree-20261124.zip`, 657 source files, without
  environment files, dependencies or generated output. Local and uploaded
  ZIP SHA256 matched:
  `2f2a8def3ccbd1d4afa08c60cf1c9a6cb0b28b769a0f10cb575b0cf5253daa37`.
- Isolated Builder installation (645 packages, 44 s) and compilation reported
  `STAGING_INSTALL_OK` and `STAGING_BUILD_OK` with no errors or warnings.
  Automatic reinstallation was **No**, and preparation wrappers ended with
  `exit 1`. Logs are in the backup directory as `candidate-install.log` and
  `candidate-build.log`.
- The user chose to skip the candidate smoke test on port 3001 entirely;
  the first startup validation happened after the production switch.
- An Administrator saved the English release notes on
  Home > Management > Updates before the switch.
- Runtime retained: Node 20, `node server.js`, port 3000, build command `true`.
  After the switch, public `/login` returned HTTP 200 (Next.js headers).
  Authenticated business workflows were verified by the user, not independently.
- Release checks: 103 test files / 1017 tests passed, TypeScript passed, and
  the isolated local production build succeeded. Supabase migrations
  `20261123190000_viewer_client_visibility.sql`,
  `20261124160000_add_quote_requested_date.sql`,
  `20261124161500_allow_editor_delete_location_history.sql` and
  `20261124164500_move_destination_to_location.sql` were applied separately
  before deployment; restoring the previous release path does not revert them.

This directory is retained as the rollback target; do not reinstall or rebuild
in it.

## Previous deployment: 2026-11-23

- Deployed source: `e9349dabb08ad7bca34db7b36b72fe81a93b51eb`
  (Viewer access to all current and future clients). The release was packaged
  before committing; all 485 source files were subsequently compared with the
  clean worktree. Only the local, development-generated `next-env.d.ts` differed;
  that file was restored to the committed release version before committing.
- Active Manager path, independently checked after the restart:
  `/artmuse-staging-20261123-tO06WQ`.
- Active SSH path: `/srv/customer/artmuse-staging-20261123-tO06WQ`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261122-R3OUOz`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261123-clzbDt/active-release.tar`.
  The private off-server copy at
  `%USERPROFILE%\ArtMuse-private-backups\20261123\active-release.tar`
  matched SHA256
  `e7fea3c1d201893aab33533463732c00cd06c621dccdf11e3451bc5750390abd`.
- Source archive: `artmuse-viewer-release.zip`, 485 source files, without
  environment files, dependencies or generated output. Local and uploaded
  ZIP SHA256 matched:
  `6976003f7ef964b550a4a4ea6cdc31a313d511b900924f1dea757a0a0bb36f27`.
- Isolated Builder installation (645 packages) and compilation reported
  `STAGING_INSTALL_OK` and `STAGING_BUILD_OK`. Automatic reinstallation was
  **No**, and preparation wrappers ended with `exit 1`. Logs are in the backup
  directory as `viewer-install.log` and `viewer-build.log`.
- Candidate `/login` returned HTTP 200 on port 3001. The user chose to skip
  authenticated candidate validation through an SSH tunnel.
- The user confirmed that an Administrator saved the English Updates notes
  and that a non-administrator could read them without editing.
- Runtime retained: Node 20, `node server.js`, port 3000, build command `true`.
  After the switch, public `/login` and all of its script assets returned
  HTTP 200. The user initially reported a normal-browser loading failure,
  while private browsing worked, and then confirmed success after reloading
  with browser caching disabled. Full authenticated business workflows and
  a real Viewer all-client grant were not independently verified.
- Release checks: 101 test files / 998 tests passed, TypeScript passed, and
  the isolated local production build succeeded. The user applied Supabase
  migration `20261123170000_viewer_all_clients.sql` separately before deployment;
  restoring the previous release path does not revert it.
- Remote follow-up remains to confirm stopping the port-3001 test process and
  removing the mistakenly uploaded backup `active-release.tar` from the active
  release root, while retaining the verified backups outside the release.

This directory was replaced as production by the 2026-11-24 release above.
It is retained as the rollback target; do not reinstall or rebuild in it.

## Previous deployment: 2026-11-22

- Deployed source: `main`, commit `c5d7f4e` (clean worktree; `git archive HEAD`
  reproduces the release source).
- Active Manager path, confirmed by the user:
  `/artmuse-staging-20261122-R3OUOz`.
- Active SSH path: `/srv/customer/artmuse-staging-20261122-R3OUOz`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261115-kCLsXz`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261122-vSYG1q/active-release.tar`.
  The private off-server copy at
  `%USERPROFILE%\ArtMuse-private-backups\20261122\active-release.tar`
  matched SHA256
  `acf105dfc4dfa355fb72c13633b552b9313312409360a93d8c07d22571ba9f00`.
  Archive readability and required environment, dependency and build entries
  were checked before proceeding.
- Source archive: `artmuse-worktree-20261122.zip`, 644 source files (Outlook
  auction meetings, Art Market layout, header nav, pending-invoice alerts,
  Updated page 7-day filter), without environment files or generated output.
  Local and uploaded ZIP SHA256 matched:
  `661a8a919e3c627a7067c82c126ed8702b0cf41fc80401af67f31fbd7ca254c9`.
- Builder installation (645 packages, ~2 min) and compilation reported
  `STAGING_INSTALL_OK` and `STAGING_BUILD_OK`. The user confirmed automatic
  reinstallation was **No** for both commands, with `exit 1` preventing an
  active-site restart. Logs are in the backup directory as
  `candidate-install.log` and `candidate-build.log`.
- Candidate startup was verified on port 3001 (`/login` HTTP 200) and the user
  validated the application visually through an SSH tunnel (Art Market Outlook
  button, menus, bell badge, Home banner, Updated page).
- An Administrator reviewed and saved the English release notes on
  Home > Management > Updates before switching.
- Runtime retained: Node 20, `node server.js`, port 3000. The user restored the
  build command to `true`, switched the site location, restarted once and
  confirmed production sign-in and key pages over HTTPS.
- Release checks: 993 tests, TypeScript and `git diff --check` passed; a local
  production build succeeded. The Supabase migration
  `20261122191000_add_market_auction_city.sql` had been applied separately
  before this file deployment; restoring the previous release path does not
  revert it.

This directory was replaced as production by the 2026-11-23 release above.
It is retained as the rollback target; do not reinstall or rebuild in it.

## Previous deployment: 2026-11-15 (2026-11-16 UTC)

- Deployed source: the current `main` worktree, including uncommitted changes
  and new files, based on `011e4688062c55df74e588d1e42ebbb908ae13f8`.
  `git archive HEAD` alone does not reproduce this release. Retain the source ZIP.
- Active Manager path, confirmed by the user:
  `/artmuse-staging-20261115-kCLsXz`.
- Active SSH path: `/srv/customer/artmuse-staging-20261115-kCLsXz`.
- Previous Manager path retained for rollback:
  `/artmuse-staging-20261114-OelyVn`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261115-5V97KV/active-release.tar`.
  The private off-server copy at
  `%USERPROFILE%\ArtMuse-private-backups\20261115-b50ef3b3\active-release.tar`
  matched SHA256
  `c266f4ab41b19ac253b6306bce93b2d6f9c51fd30a624bea304783c2186c9661`.
  Archive readability and required environment, dependency and build entries
  were checked before proceeding.
- Source archive: `artmuse-worktree-20261115.zip`, containing 473 source files,
  including the new Updates page and migrations, without environment files or
  generated dependencies/build output. Local and uploaded ZIP SHA256 matched:
  `85da05dc5b2e40ad8bf8b657b11d326931204cb6cd36ec987ab9e56ec5ad1100`.
  The tested local source files still matched the packaging manifest.
- Builder installation and compilation reported `STAGING_INSTALL_OK` and
  `STAGING_BUILD_OK`. The user confirmed automatic reinstallation was **No**
  for both commands, with `exit 1` preventing an active-site restart.
  Logs are in the private backup directory as `candidate-install.log` and
  `candidate-build.log`.
- Candidate startup was verified through an SSH tunnel on port 3001. Its login
  and application page shells returned HTTP 200; `/api/me` reported
  `loggedIn: false` without credentials, as implemented.
  The user validated grouping, factsheet order, auction dates and images.
- An Administrator reviewed and saved Updates before switching; persistence was
  independently verified at `2026-11-16 03:06:14.046756+00`.
  The user confirmed a non-administrator could read it without edit controls.
- Runtime retained: Node 20, `node server.js`, port 3000. The user confirmed
  restoring the build command to `true`, explicitly approved the switch, then
  confirmed saving the new path and restarting once.
- Production HTTPS login returned HTTP 200. The live Updates bundle
  `page-9440d55eb4b9d1fd.js` matched the candidate's SHA256:
  `f92d8bc102a24e42fb065c5cc02447b9c32b46fbb1b496068725a34d332d7d51`.
  The user confirmed production sign-in, Updates, proposal/factsheet sorting,
  images, filters and navigation checks. The test server was stopped;
  a remote connection to port 3001 was independently refused.
- Release checks: 77 focused tests, TypeScript and `git diff --check` passed.
  Supabase migrations had already been applied separately before this file
  deployment; restoring the previous release path does not revert them.

This directory was replaced as production by the 2026-11-22 release above.
It is retained as the rollback target; do not reinstall or rebuild in it.

## Previous deployment: 2026-11-14

- Deployed source: `main`, commit `011e4688062c55df74e588d1e42ebbb908ae13f8`.
- Active Manager path, as confirmed by the user: `/artmuse-staging-20261114-OelyVn`.
- Active SSH path: `/srv/customer/artmuse-staging-20261114-OelyVn`.
- Previous Manager path retained for rollback: `/artmuse-staging-20261112-iiQUtU`.
- Complete previous-release backup:
  `/srv/customer/artmuse-backup-20261114-pXt6Fq/active-release.tar`.
  An off-server copy was verified against SHA256
  `0de4c1b93c203d7d5c374f291ce6b09134255475685f62be4220ac8e7bc00347`.
- Source ZIP SHA256:
  `84300373f2eb4620372ea00e89f3e4dc10e0fbf86cc0a29fd6694ff91c58998c`.
- Builder installation and compilation reported `STAGING_INSTALL_OK`
  and `STAGING_BUILD_OK`. Candidate `/login` returned HTTP 200 on port 3001;
  the candidate test process was then stopped.
- Runtime retained: Node 20, `node server.js`, port 3000. The user confirmed
  the build command was restored to `true` before switching.
- The user confirmed the production restart, sign-in, images and the corrected
  sale date. `https://artmuse.ch/login` independently returned HTTP 200 after
  the switch. Other authenticated business workflows were not verified.

Recheck the active path in the Manager before the next deployment. Never install
dependencies or rebuild in the active directory listed above.

## Safety rules

- Never install dependencies or build in the active release directory.
- Read the active path from Manager > Advanced > General before each deployment.
  After a switch, the previous staging directory is the active production release.
  Do not assume `/sites/artmuse.ch` is still active.
- Retain the previous complete release and a verified off-server backup;
  copy the verified archive to
  `\\SERVEUR\Company\9010 BASES\artmuse\sauvegarde\infomaniak-releases\`
  (two most recent releases only) so it is covered by the off-site backup.
- Keep Node upgrades, SSL/DNS changes and Supabase migrations separate.
  File rollback does not reverse database migrations.
- Changing the Node version in Manager > Advanced > Node.js deletes
  `node_modules` in the **active** release, may rebuild it and puts the site
  in maintenance. Take a verified backup first and plan for an interruption;
  if the app reports `Cannot find module 'next'`, restore only `node_modules`
  from the backup tar.
- Use the Node.js SFTP connection shown in the Manager, not the Apache/PHP
  connection. Verify the SSH host key through a trusted source.
- Do not use `rollback-prod.ps1` for this workflow: it targets the old fixed
  directory and uses in-place restoration rather than release switching.

## Working from either Windows PC

Keep this guide and the source code in the repository. Retrieve the same approved
commit on each PC; check for local uncommitted changes before packaging.
Do not overwrite another PC's work during synchronization.

Install Node/npm, Git, an archive tool and WinSCP (SFTP) on the deployment PC.
Use paths relative to the checkout in future automation rather than a fixed
Windows user directory. Obtain production credentials through the approved secure
channel; never commit them or sync environment files through Git.

The deployment archive must contain the intended current source files, including
new files, `package.json`, `package-lock.json`, `server.js`, Next.js/TypeScript/
PostCSS configuration, application assets and required runtime scripts.
Exclude `.git`, `.env*`, private keys, logs, local backups, `node_modules`, `.next`
and other generated output. Windows dependencies/builds must not be uploaded as
Linux release artifacts. Validate the archive file list before upload.

## 1. Back up the active release

Record the Manager execution path and current Node version, launch command,
port and build command. Map the Manager path to the actual SSH path under
`/srv/customer`; verify it before proceeding.

Create a private backup directory outside the active site with `mktemp -d`.
Its template requires six uppercase `X` characters. Save the exact returned
path; shell variables do not survive a new SSH session.

Create an uncompressed tar archive of the complete active release, including
hidden configuration, installed dependencies and `.next`. Use `umask 077`.
Do not edit or deploy into that release during the copy; mutable uploads/caches
may require a separate consistent backup strategy.

Verify archive readability with `tar -tf`, and check for:

- `.env.production`
- `package.json` and `package-lock.json`
- `.next/BUILD_ID`
- `node_modules/next/package.json`

Download through SFTP to a private local directory outside cloud-synced folders.
Compare `sha256sum` on the server with Windows
`Get-FileHash -Algorithm SHA256 -LiteralPath '<local archive path>'`.
Store the backup securely: it contains production secrets.

Then copy the verified archive to the restricted company share so it is
covered by the confirmed off-site backup, and verify the copy's hash:

```powershell
New-Item -ItemType Directory -Force -Path '\\SERVEUR\Company\9010 BASES\artmuse\sauvegarde\infomaniak-releases\<yyyymmdd>' | Out-Null
Copy-Item '<local archive path>' '\\SERVEUR\Company\9010 BASES\artmuse\sauvegarde\infomaniak-releases\<yyyymmdd>\active-release.tar'
Get-FileHash -Algorithm SHA256 -LiteralPath '\\SERVEUR\Company\9010 BASES\artmuse\sauvegarde\infomaniak-releases\<yyyymmdd>\active-release.tar'
```

The hash must match the server value. Keep only the two most recent
releases in `infomaniak-releases`; delete older ones during the copy step.
Once the share copy is verified, the local PC copy in
`%USERPROFILE%\ArtMuse-private-backups` may be deleted: old release
archives have little long-term value because source is rebuilt from
GitHub and secrets live in the vault; only the latest archives matter for
fast rollback. Copies made before this procedure existed remain scattered
on the office PC (23-25 November) and the laptop (29 November,
1 December); clean them up after confirming the current release's share
copy.

Archive readability and matching checksums verify transfer integrity, not a
complete disaster-recovery test. Supabase and external document storage need
their own backups.

## 2. Prepare a new release

### 2a. Preferred: clone the exact commit through the Builder (validated 2026-12-12)

The repository is public and the server has `git` 2.39.5, so the source can be
fetched directly from GitHub instead of building, uploading and extracting an
archive. The full clone, `npm ci` and `npm run build:prod` sequence was
validated for the 2026-12-14 production release.

Rules:

- Deploy a full commit SHA that is already on `origin/main`, never a branch name.
  Record the SHA in the release notes instead of an archive hash.
- The target directory must be new. Do not run `git pull` in the active release.
- Keep the build command in the Manager only for the run, then restore it to
  `true`. Automatic reinstallation must be **No** and the command must end with
  `exit 1`.
- If the repository becomes private, add a read-only deploy key or token on the
  server; never put credentials in the build command or this document.

Build command template (replace the directory name, SHA and active path):

```sh
umask 077; R=/srv/customer/artmuse-staging-<date>-<suffix>; [ ! -e "$R" ] && [ ! -e "${R}-build.log" ] && (git clone --no-checkout https://github.com/LHOOQ1967/ARTWORK-APP.git "$R" && cd "$R" && git checkout --detach <full-sha> && [ "$(git rev-parse HEAD)" = <full-sha> ] && cp -n <active-release>/.env.production . && chmod 600 .env.production && npm ci --include=dev --no-audit --no-fund && echo STAGING_INSTALL_OK && npm run build:prod && echo STAGING_BUILD_OK && test -s .next/BUILD_ID && test -f node_modules/next/package.json && echo CANDIDATE_BUILD_CHECK_OK) > "${R}-build.log" 2>&1; exit 1
```

Then verify `STAGING_INSTALL_OK`, `STAGING_BUILD_OK`, `.next/BUILD_ID` and
`node_modules/next/package.json`, and continue with sections 4 and 5. Backup
(section 1), path switch and restart remain manual.

### 2b. Fallback: upload an archive

Create a unique private directory such as
`/srv/customer/artmuse-staging-<date>-XXXXXX` using `mktemp -d`.
Upload the source archive, compare its SHA256, then extract only in that new
directory. Verify `pwd`, `package.json`, `package-lock.json` and `server.js`.

Copy `.env.production` from the currently active release without overwriting an
existing staging file, then set its permissions to `600`. Do not display its
contents. Check whether additional runtime configuration is required; copying
one environment file is not a guarantee that all configuration is complete.

The successful Infomaniak configuration in `next.config.ts` used:

```js
experimental: {
  workerThreads: true,
  webpackBuildWorker: false,
  cpus: 1,
},
```

With the previous settings, the Builder failed with `kill EACCES`; the settings
above allowed compilation to complete. Revalidate after Next.js upgrades.
These settings must be present in the candidate release; they were initially
tested by editing the staging copy on the server.

## 3. Install and compile through the Builder

The SSH console has restrictive resources. The Builder successfully installed
645 packages in approximately two minutes. This does not establish that the
SSH installation problem has been resolved.

**Important Manager behavior:** a successful Builder command automatically
restarts the active application. Selecting automatic dependency reinstallation
can delete the active site's `node_modules` before the custom command runs.

For isolated preparation:

1. Leave Node, startup command and port unchanged.
2. Always select **No** for automatic dependency reinstallation.
3. Use an exact, verified candidate path, not a wildcard.
4. Redirect output to a private log outside the active release.
5. End the wrapper with `exit 1` to prevent the documented success-triggered
   restart. The Manager failure indicator is intentional; inspect logs and
   explicit success markers to distinguish actual task success from failure.

Templates below contain placeholders: replace them with verified absolute
paths before use. Use a new log name for each attempt.

Installation:

```sh
(umask 077; cd <candidate-path> && npm ci --include=dev --no-audit --no-fund && echo STAGING_INSTALL_OK) > <private-install-log> 2>&1; exit 1
```

Compilation:

```sh
(umask 077; cd <candidate-path> && npm run build:prod && echo STAGING_BUILD_OK) > <private-build-log> 2>&1; exit 1
```

Require the corresponding success marker and inspect warnings/errors before
continuing. Do not silently treat the Manager's deliberate failure as proof of
task success. Logs can contain sensitive application details; do not publish them.

The successful release used Node 20.20.2, npm 10.8.2 and Next.js 16.2.3.
Node 20 remains a separate maintenance item; check dependency engine requirements
and supported Infomaniak runtimes before the next release.

## 4. Candidate startup

The user has declined the candidate smoke test on port 3001 for future
deployments. Do not run it. Candidate startup is therefore not verified before
the production switch; check startup logs, HTTPS and business workflows after
the switch, and keep the previous release available for rollback.

## 5. Switch production with explicit approval

**Mandatory before every production release:** an Administrator must open
**Home > Management > Updates**, review the single shared page in English,
correct or complete the release notes prepared from verified candidate changes,
and save it. If no notes have been prepared, draft them from those changes first.
Verify the saved content and Last updated timestamp, and confirm a non-administrator can
read it without edit controls. Include relevant user actions or known limitations.
Do not switch production until this step is complete. This is an operator
checklist requirement, not an automated deployment gate.

For the first release introducing Updates, apply
`20261115211000_add_application_updates.sql` separately before testing the
candidate. Populate and verify `/updates` on the authenticated candidate before
switching, since the current production UI does not yet include this page.
The content is shared through Supabase, so subsequent edits are visible
immediately to users who open or reload Updates, independently of release rollback.

Schedule a possible short interruption. Record the previous execution path for
rollback before changing any settings.

1. Reset the Manager build command to `true`; save it. Do not click Build.
2. Keep the tested Node version, `node server.js` and port 3000 unchanged.
3. Set Manager > Advanced > General > site location to the exact candidate path
   relative to `/srv/customer` (omit that prefix).
4. If a dialog proposes moving, replacing or deleting files, cancel and inspect
   it. Do not assume behavior across Manager changes.
5. Save, then restart once through the Manager.
6. Check startup logs and the main HTTPS domain without bypassing TLS checks.
7. Test sign-in, Active/All/Archives/Collection, filters, category factsheets,
   images and Back after editing. Avoid destructive test changes to real data.

The new directory is now production despite its `staging` name. Record it as the
active release for the next deployment. Do not rebuild or reinstall into it.
Keep the prior directory and backup until validation is complete.

## 6. Roll back

Restore the previous Manager execution path, save and restart. Keep Node,
startup command and port at their previously validated settings.
Do not copy files over the failed release or run an in-place dependency install.
If database changes accompanied the release, assess compatibility separately.

## Automation boundary

Safe candidates for a future cross-PC PowerShell/Node tool:

- package sources from the checkout, reject secrets and unsafe archive paths;
- record commit/dirty state, file manifest and SHA256;
- generate exact-path installation/build commands with private logs and markers;
- validate transfer integrity, task logs and HTTP smoke tests;
- produce a release record with active/previous paths and rollback instructions.

SFTP transfer can use WinSCP with credentials supplied securely at runtime.
Do not hardcode passwords or accept unverified host keys.

Keep Manager build launch, automatic-reinstall **No**, path switch and final
restart manually confirmed until supported API operations and permissions have
been verified. No fully automated deployment tool is implemented by this guide.
Do not automate the Manager by guessing endpoints or relying on fragile UI clicks.

## Official references

- [Configure a Node.js site](https://www.infomaniak.com/fr/support/faq/2535/modifier-la-configuration-dun-site-nodejs-infomaniak)
- [SSH resource limits](https://www.infomaniak.com/fr/support/faq/2276/comprendre-les-limites-des-scripts-ssh)
