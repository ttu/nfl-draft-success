# isolagent sandbox

Runs Claude Code for this repo in an [isolagent](https://github.com/kipinasoftware/isolagent) microVM, with Node, pnpm and Playwright's Chromium. Everything project-specific is in the repo:

- `../.isolagent.toml`: names the flavor, adds this site's hosts to the allow list, runs `pnpm install` and registers the `playwright` MCP server `/visual-verify` uses.
- `claude-node/`: the flavor (`Dockerfile`, `entrypoint.sh`, `isolagent.toml` with the base egress: Anthropic, GitHub, npm).

## First time

1. Install isolagent (see its README) and run `isolagent init` once. It writes `~/.config/isolagent/config.toml`, which this repo doesn't ship: it holds your machine and accounts.
2. In the repo: `isolagent run -p 3273 -p 4173` (ports for `pnpm dev` and `pnpm preview`).
3. Approve `.isolagent.toml` and the flavor when asked, then let it build the image (a few minutes).
4. `/login` in Claude Code once. The login is shared with your `claude-sandbox` flavor.

After that, `isolagent run -p 3273 -p 4173` joins or starts the sandbox. Any change to these files asks for approval again at the next start and rebuilds the image if the flavor changed.

## Keeping it in sync

- Mirrors `../.sbx/nfl-draft-success/nfl-draft-success.yaml`: a new external host goes in both allow lists.
- `Dockerfile` pins `PNPM_VERSION` (package.json `packageManager`) and `PLAYWRIGHT_VERSION` (the lockfile's `@playwright/test`). Bump them with those.
- `@playwright/mcp@0.0.84` in `.isolagent.toml` matches the sbx kit.
- `cpus`, `memory_mib` and `kits` can't be set here: isolagent refuses them in a project's own flavor. Size the VM with `--cpus` / `--mem`.
