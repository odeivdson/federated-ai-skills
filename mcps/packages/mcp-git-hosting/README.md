# `@dev-context-mcps/mcp-git-hosting`

Read-only MCP server for inspecting Pull Requests/MRs, changed files, review comments, CI pipeline status, and masked job log tails on GitHub, GitLab, and Azure DevOps.

Supports automatic local `git remote` and credential/extraheader inference when running inside a repository.

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `GIT_PROVIDER` | No | inferred from local remote (`github` fallback) | `github`, `gitlab`, or `azure-devops` |
| `GIT_API_URL` | No | inferred from provider/remote | API base URL |
| `GIT_TOKEN` | No | inferred via git credential helper | Access token / PAT |
| `GIT_AUTH_MODE` | No | inferred | `basic` or `bearer` |
| `GIT_ALLOWED_HOSTS` | No | — | Comma-separated allowlist for custom hosts when `GIT_API_URL` is unset |
| `GIT_TIMEOUT_MS` | No | `10000` | Request timeout in milliseconds |

## Security Notes

- `getJobLogTail` follows redirects manually, validates each target with `assertSafeHttpUrl`, and strips `Authorization` / `PRIVATE-TOKEN` on cross-origin redirects.
- Log output is bounded and passed through `maskSensitiveText`.

## Tools

- `git_get_pull_request` — Fetch PR/MR metadata.
- `git_list_pr_files` — List changed files and diff stats.
- `git_get_pr_comments` — Fetch review comments/threads.
- `git_get_pipeline_status` — Inspect CI check runs / pipelines for a ref.
- `git_get_job_log_tail` — Fetch bounded, masked tail lines of a CI job log.
