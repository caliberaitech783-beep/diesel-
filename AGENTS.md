# Diesel repository guidance

- Put each feature under `src/features/<feature>/` and name it using product terminology. Give each file a clear responsibility and a name that makes it easy to find. Keep each feature’s UI, business rules, and data access in separate modules and put its tests alongside the feature. Create folders as the product needs them.
- Keep frontend and server entry points focused on startup and wiring. Give each new feature its own module. Put calculations and business rules in feature modules so page components and HTTP handlers can delegate to them.
- Keep code in its feature until another feature needs it. Name shared modules for what they do.
- Use one package manager and commit its lockfile. Keep secrets, local databases, uploads, and generated builds out of Git. Add an `.env.example` with placeholder values when configuration is needed.
- Keep the README short. Document the actual entry points, where to add a feature, and the commands to run, test, and build. When deployment is set up, use the documented production build from a clean checkout and record the deploy steps and required configuration. Update the README with any change to those instructions and verify the affected commands.
- Keep changes focused. Run relevant checks for the affected workflows and business rules before finishing.
- Use the display name **Cost Centre Master**. Vehicles + equipment describes its data only; do not add Vehicle or Equipment to the master name. Its Master Data must include all visible Pulse Equipment Master assets, including vehicles and non-road equipment, with site access preserved. Keep Diesel-specific fuel, ownership and meter settings separate from the source data; do not invent or auto-approve them.

## Deploying Diesel

- Merging to `main` in `caliberaitech783-beep/diesel-` deploys to production: the shared GitHub Actions workflow `Test and deploy Diesel` tests, builds, deploys and verifies every merge, so merge only what is ready to go live and do not start the workflow again after a merge. See the README deployment section for configuration and the Azure Deployment Center fallback.
- Check the workflow run and verify the expected release at `https://pulse-lll.cmll.in/healthz`. GitHub Actions uses the app-scoped Azure identity when configured, so a Codex chat does not need its own Azure portal login to deploy.

## Keeping changes fast and the site steady

Every merge restarts the live site for about a minute, so the number of merges matters more than their size.

- Start from the latest `main` (`git fetch` and reset or rebase) before every change. Other chats and people merge here too; stale work collides and has to be redone.
- One release per request. When the owner asks for several changes in one message, build them on one branch and merge once. Do not merge follow-up tidy-ups one at a time.
- Do not build or merge for an explanation-only request ("just tell me"). Wait for a clear go-ahead, and settle open choices in that answer so the change is built once.
- If a request is unclear enough that a wrong guess means a second release, ask one short question first.
- Never skip the tests or the live check to save time; together they take about a minute. A broken release costs far more.
- A change to documentation only (this file, the README) does not need a release: put `[skip ci]` in the merge commit message so the site is not restarted.
- If the site misbehaves after a merge, fix forward in one further merge or revert that merge. Do not start the workflow by hand as well.

### Where the time goes

Measured on 1 December 2026: from merge to live is about 75 seconds (tests 10 s, deploy 20 s, live check 15 s), and the pull-request check before it about 45 seconds. Everything else in a request is building it. So:

- Run `npm test` and `npm run build` locally, open the pull request, and merge the moment its "Test and build" check passes. `main` requires that check, so it cannot be skipped; poll it every few seconds rather than every 15.
- Do not read the whole app before a change. Use the map below, read the nearest existing example, and copy its shape.
- Check a new or reshaped screen in a browser once, at the end. A rule or wording change is covered by its tests.
- Report as soon as the `main` run's "Verify deployed commit and Diesel access" step passes. Do not redeploy when asked to "deploy it" after that; confirm the live commit at `/healthz`.

### Local setup

`npm ci` fails where `cdn.sheetjs.com` is blocked and leaves `node_modules` empty. There, install without it and add the registry copy for tests only: remove the `xlsx` line from a copy of `package.json`, `npm install`, then `npm install --no-save xlsx`. Never commit that change.

### Adding an entry module

An entry is one line in `src/features/entries/catalog.mjs` plus these, and nothing else needs reading first. Material In (`E18`) is the latest complete example.

- Rules: a function named for the entry id in `purchasing.mjs`, `receiving.mjs`, `stock-entries.mjs` or `accounts-and-close.mjs`; return `approvals: []` to post on save.
- Number series: `document-numbering.mjs` (module code) and the numbering branch in `entry-store.mjs`.
- Who sees it: `entry-visibility.mjs`. Where it sits in the Workspace and menu: `workspace-map.mjs` (and catalog order).
- Its own form: `<name>-fields.mjs` (form, heading, saved view), hooked in `entry-page.mjs` (`editableFields`, the `order` list, button labels, the saved view) and `entry-shell.mjs` (styles, script, body class). Browser code goes in `assets/<name>-form.js`, wrapped in a block so its names stay private.
- Picking a record of another site under a location: copy `material-in-schedules.mjs` and its two blocks in `routes.mjs` (the `.json` list and the writer chosen before `store.write`).
- Controls inside a form that are not fields of the entry (a picker's search box) need `form="<any other id>"`, or the field-order guard in `assets/field-navigation.js` blocks typing in them.
- Tests that count entries: `all-entries-page.test.mjs`, `workspace-dashboard.test.mjs`, and the full flow in `opening-stock.test.mjs`, which must make one of every entry.

## Inside Caliber One

Caliber One (`pulse.cmll.in/one`) keeps Diesel loaded as a tab beside Pulse, Pulse-II and HR Pulse. A browser tells a framed page it is visible even when the window hides it, so until 29 December 2026 Diesel's refreshes ran in every open window whichever tab was on screen. Caliber One now tells each tab whether it is the open one; `src/features/caliber-one/assets/one-tab.js` (in every page head, right after the sign-in guard) makes a tab that is not open report itself hidden, as when the person switches browser tabs. A new background refresh must stop for a hidden page (`document.visibilityState` or `document.hidden`), as the existing ones do.

## Messages to the person

When something is refused or does not happen, the message says what was refused, exactly why, and what to do next, in plain words.
Name the entry by its name and number ("the Diesel indent CMLL/IND/JOC/26-27/00039"), never by its code ("E1").
Show dates as DD-MM-YYYY. Do not write "Check…", "Invalid…" or "for this site and date" without the reason.
