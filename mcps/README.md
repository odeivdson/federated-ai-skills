# dev-context-mcps

![License](https://img.shields.io/badge/License-MIT-blue)
![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6)
![MCP](https://img.shields.io/badge/Protocol-MCP-blueviolet)

Modular **Model Context Protocol (MCP)** servers in **Node.js / TypeScript** that connect local AI coding agents directly to **Jira**, **Observability** (Kibana, Grafana, Dynatrace), and **Read-Only Databases** (MongoDB, Sybase)—removing the developer as the manual copy-paste bottleneck.

---

## Architecture

```mermaid
flowchart LR
    AI["Local AI Agent / IDE"] -->|"stdio MCP"| Jira["packages/mcp-jira (Phase 1 MVP)"]
    AI -.->|"Phase 2"| Obs["packages/mcp-observability (Kibana, Grafana, Dynatrace)"]
    AI -.->|"Phase 3"| Data["packages/mcp-data-readonly (MongoDB, Sybase)"]
    AI -.->|"Phase 4"| ITSM["packages/mcp-freshservice (Change/GMUD)"]
    Jira -->|"REST v2/v3 (Read + Gated Writes)"| JiraAPI["Jira Cloud / Server"]
```

## Packages

| Package | Status | Purpose |
| --- | --- | --- |
| [`@dev-context-mcps/shared`](packages/shared) | Ready | Stderr-only structured logging, env helpers, MCP response formatters |
| [`@dev-context-mcps/mcp-jira`](packages/mcp-jira/README.md) | **Phase 1 MVP** | Read Epics/Stories/Subtasks, validate branch-to-story alignment, gated technical note updates |
| [`@dev-context-mcps/mcp-observability`](packages/mcp-observability/README.md) | **Phase 2 Ready** | Read-only log/metric/trace queries across Kibana/Elasticsearch, Grafana, and Dynatrace |
| [`@dev-context-mcps/mcp-data-readonly`](packages/mcp-data-readonly/README.md) | **Phase 3 Ready** | Read-only schema sampling & bounded queries for MongoDB and Sybase |
| [`@dev-context-mcps/mcp-freshservice`](packages/mcp-freshservice/README.md) | **Phase 4 Ready** | Freshservice Change/GMUD schema discovery, Executive Summary creation, and Change Tasks |
| [`@dev-context-mcps/mcp-git-hosting`](packages/mcp-git-hosting/README.md) | **Ready** | Read Pull Requests/MRs, diffs, comments, CI check runs, and masked job logs (GitHub/GitLab/Azure DevOps) |
| [`@dev-context-mcps/mcp-confluence-docs`](packages/mcp-confluence-docs/README.md) | **Ready** | Search CQL and read Confluence runbooks, ADRs, and RFCs in plain text |
| [`@dev-context-mcps/mcp-messaging-brokers`](packages/mcp-messaging-brokers/README.md) | **Ready** | Read-only Kafka consumer lag and RabbitMQ queue/DLQ peek with PII masking |
| [`@dev-context-mcps/mcp-postgres-redis`](packages/mcp-postgres-redis/README.md) | **Ready** | Read-only bounded PostgreSQL queries (`SELECT`/`WITH`/`EXPLAIN`) and Redis key/TTL inspection |

---

## Quick Start (Phase 1: `mcp-jira`)

```bash
# 1. Auto-install & build if dist/ is missing (or run npm install && npm run build)
node scripts/ensure-ready.mjs
npm test

# 2. Configure environment variables (copy .env.example) and register mcp-config.example.json in your IDE
cp .env.example .env
```

### Registering `mcp-jira` in Your IDE / MCP Client

```json
{
  "mcpServers": {
    "jira": {
      "command": "node",
      "args": ["packages/mcp-jira/dist/index.js"],
      "env": {
        "JIRA_BASE_URL": "https://your-org.atlassian.net",
        "JIRA_AUTH_MODE": "cloud",
        "JIRA_EMAIL": "<your-jira-email>",
        "JIRA_API_TOKEN": "${JIRA_API_TOKEN}",
        "JIRA_ALLOW_WRITES": "false"
      }
    }
  }
}
```

> **Security Default:** `JIRA_ALLOW_WRITES=false` keeps `mcp-jira` read-only (write tools return a dry-run preview). Set `JIRA_ALLOW_WRITES=true` only when you want the agent to post comments or update technical notes.

---

## Permanent Environment Variables (Linux & Windows)

All MCP servers use `loadDotEnvIfPresent()`, so you can either store credentials in a `.env` file **or** set them permanently in your OS user environment (referenced via `${VAR_NAME}` in `mcp-config.json`).

### Option 1: `.env` File (Recommended for Local Isolation)
- **Per-repo:** copy `mcps/.env.example` to `mcps/.env` and fill in your credentials (`.env` is gitignored).
- **Global (`~`) install:** place `.env` at `~/.agents/mcps/.env` so every repository shares the same MCP credentials without duplicating secrets.

### Option 2: Linux / macOS (Permanent Shell Profile)
Add `export` lines to `~/.bashrc` (Bash) or `~/.zshrc` (Zsh):

```bash
cat << 'EOF' >> ~/.bashrc
export JIRA_EMAIL="you@example.com"
export JIRA_API_TOKEN="your-token"
export GIT_TOKEN="your-git-token"
EOF

source ~/.bashrc
```

> **IDE Tip (Linux/macOS):** If you launch your IDE from a desktop shortcut instead of a terminal, also add the exports to `~/.profile` (or `~/.zprofile`) and log out/in (or launch the IDE from a terminal) so it inherits the variables.

### Option 3: Windows (Permanent User Variables)

**PowerShell (Recommended — avoids `setx` 1024-character limit):**
```powershell
[Environment]::SetEnvironmentVariable("JIRA_EMAIL", "you@example.com", "User")
[Environment]::SetEnvironmentVariable("JIRA_API_TOKEN", "your-token", "User")
[Environment]::SetEnvironmentVariable("GIT_TOKEN", "your-git-token", "User")
```

**Or via Windows GUI:**
1. Press `Win + R`, run `sysdm.cpl`, and open **Advanced** -> **Environment Variables...**
2. Under **User variables for `<you>`**, click **New...** and add each variable/value.

> **Important:** After setting permanent environment variables on Windows or Linux, **fully restart your terminal and IDE** so MCP child processes receive the updated environment. Verify with `node ~/.agents/mcps/scripts/doctor.mjs` (or `node mcps/scripts/doctor.mjs`).

---

## Roadmap

- [x] **Phase 1:** Workspace foundation, ADRs, `@dev-context-mcps/shared`, and `@dev-context-mcps/mcp-jira`
- [x] **Phase 2:** `@dev-context-mcps/mcp-observability` (Kibana / Elasticsearch, Grafana, Dynatrace read-only tools)
- [x] **Phase 3:** `@dev-context-mcps/mcp-data-readonly` (MongoDB & Sybase read-only query/schema tools)
- [x] **Phase 4:** `@dev-context-mcps/mcp-freshservice` (Change/GMUD schema discovery, dry-run validation, and tasks)
- [x] **Phase 5:** `@dev-context-mcps/mcp-git-hosting`, `mcp-confluence-docs`, `mcp-messaging-brokers`, and `mcp-postgres-redis`
