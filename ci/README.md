# CI/CD templates (not enabled yet)

These GitHub Actions workflows are provided as templates and are intentionally **not** active: they live in
`ci/github-actions/` instead of `.github/workflows/`, so nothing runs when the repository is pushed.

## Enable CI

1. Copy `ci/github-actions/ci.yml` to `.github/workflows/ci.yml` and commit/push.
2. No secrets are required: the workflow starts a PostgreSQL 16 service container, creates the `lunja_village_test`
   and `lunja_village_e2e` databases, runs `pnpm typecheck`, `pnpm test` (API suites against the test DB) and
   `pnpm build`, then runs the Playwright suite against the dedicated E2E database with production preview builds
   (`PLAYWRIGHT_CHANNEL=chromium`; the local config defaults to system Chrome).
3. Optional hardening: protect `main`, require the `api-and-build` and `e2e` checks before merging, and add Dependabot.

## Enable CD (release to the server)

1. Prepare the server per `deploy/README.md` (Caddy + systemd units `lunja-api` / `lunja-worker`, `.env` with
   production values, passwordless `sudo systemctl restart lunja-api lunja-worker` for the deploy user).
2. Add repository secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_PATH` and optionally
   `DEPLOY_SSH_PORT`.
3. Create a protected GitHub environment named `production` (required reviewers recommended).
4. Copy `ci/github-actions/deploy.yml` to `.github/workflows/deploy.yml` and push. Releases are manual
   (`workflow_dispatch`, pick a branch or tag); the workflow rsyncs the code (keeping `.env`, `data/`, `backups/`,
   `node_modules` on the host) and runs `scripts/deploy.sh`:
   backup → install → build → migrate → restart services → health checks.

The same release can be run manually on the server at any time: `NODE_ENV=production bash scripts/deploy.sh`.
