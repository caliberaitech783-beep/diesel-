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
