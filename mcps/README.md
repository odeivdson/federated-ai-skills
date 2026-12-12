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

## Roadmap

- [x] **Phase 1:** Workspace foundation, ADRs, `@dev-context-mcps/shared`, and `@dev-context-mcps/mcp-jira`
- [x] **Phase 2:** `@dev-context-mcps/mcp-observability` (Kibana / Elasticsearch, Grafana, Dynatrace read-only tools)
- [x] **Phase 3:** `@dev-context-mcps/mcp-data-readonly` (MongoDB & Sybase read-only query/schema tools)
