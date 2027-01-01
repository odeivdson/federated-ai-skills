import { execFileSync } from "node:child_process";

export type GitProvider = "github" | "gitlab" | "azure-devops";

export interface InferredGitRemote {
  provider: GitProvider;
  apiUrl: string;
  defaultRepo?: string;
  httpsUrl?: string;
  host: string;
}

export interface InferredGitAuth {
  token?: string;
  authHeader?: string;
  authMode?: "basic" | "bearer" | "extraheader";
}

export function parseGitRemoteUrl(remoteUrl: string): InferredGitRemote | null {
  const raw = remoteUrl.trim().replace(/\.git$/i, "");
  if (!raw) return null;

  // Azure DevOps SSH: <user>@ssh.dev.azure.com:v3/org/project/repo or ssh://<user>@ssh.dev.azure.com/v3/org/project/repo
  const adoSshMatch = raw.match(/^(?:ssh:\/\/)?[^@]+@ssh\.dev\.azure\.com[:/]v3\/([^/]+)\/([^/]+)\/([^/]+)$/i);
  if (adoSshMatch) {
    const [, org, project, repo] = adoSshMatch;
    return {
      provider: "azure-devops",
      apiUrl: `https://dev.azure.com/${org}/${project}`,
      defaultRepo: repo,
      httpsUrl: `https://dev.azure.com/${org}/${project}/_git/${repo}`,
      host: "dev.azure.com",
    };
  }

  // Azure DevOps legacy SSH: <org>@vs-ssh.visualstudio.com:v3/org/project/repo
  const adoVsSshMatch = raw.match(/^(?:ssh:\/\/)?[^@]+@vs-ssh\.visualstudio\.com[:/]v3\/([^/]+)\/([^/]+)\/([^/]+)$/i);
  if (adoVsSshMatch) {
    const [, org, project, repo] = adoVsSshMatch;
    return {
      provider: "azure-devops",
      apiUrl: `https://dev.azure.com/${org}/${project}`,
      defaultRepo: repo,
      httpsUrl: `https://dev.azure.com/${org}/${project}/_git/${repo}`,
      host: "dev.azure.com",
    };
  }

  // Generic SSH: <user>@<host>:owner/repo or ssh://<user>@<host>/owner/repo
  const sshMatch = raw.match(/^(?:ssh:\/\/)?[^@]+@([^:/]+)[:/](.+)$/);
  if (sshMatch && sshMatch[1] !== undefined && sshMatch[2] !== undefined) {
    const host = sshMatch[1];
    const path = sshMatch[2].replace(/^\/+/, "");
    if (host.toLowerCase().includes("gitlab")) {
      return {
        provider: "gitlab",
        apiUrl: `https://${host}/api/v4`,
        defaultRepo: path,
        httpsUrl: `https://${host}/${path}`,
        host,
      };
    }
    const apiUrl = host.toLowerCase() === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`;
    return {
      provider: "github",
      apiUrl,
      defaultRepo: path,
      httpsUrl: `https://${host}/${path}`,
      host,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  const host = parsed.hostname;
  const pathname = parsed.pathname.replace(/^\/+|\/+$/g, "");

  // Azure DevOps HTTPS:
  // - https://dev.azure.com/{org}/{project}/_git/{repo}
  // - https://{org}.visualstudio.com/{project}/_git/{repo}
  // - https://{org}.visualstudio.com/DefaultCollection/{project}/_git/{repo}
  // - https://{onprem-host}/{collection}/{project}/_git/{repo}
  const adoGitIdx = pathname.indexOf("/_git/");
  if (adoGitIdx !== -1 || host.toLowerCase() === "dev.azure.com" || host.toLowerCase().endsWith(".visualstudio.com")) {
    if (adoGitIdx !== -1) {
      const prefix = pathname.slice(0, adoGitIdx);
      const repo = pathname.slice(adoGitIdx + "/_git/".length).split("/")[0];
      return {
        provider: "azure-devops",
        apiUrl: `${parsed.protocol}//${parsed.host}/${prefix}`,
        defaultRepo: repo,
        httpsUrl: `${parsed.protocol}//${parsed.host}/${pathname}`,
        host: parsed.host,
      };
    }
    return {
      provider: "azure-devops",
      apiUrl: `${parsed.protocol}//${parsed.host}/${pathname}`,
      httpsUrl: `${parsed.protocol}//${parsed.host}/${pathname}`,
      host: parsed.host,
    };
  }

  if (host.toLowerCase().includes("gitlab")) {
    return {
      provider: "gitlab",
      apiUrl: `${parsed.protocol}//${parsed.host}/api/v4`,
      defaultRepo: pathname,
      httpsUrl: `${parsed.protocol}//${parsed.host}/${pathname}`,
      host: parsed.host,
    };
  }

  const apiUrl =
    host.toLowerCase() === "github.com" ? "https://api.github.com" : `${parsed.protocol}//${parsed.host}/api/v3`;
  return {
    provider: "github",
    apiUrl,
    defaultRepo: pathname,
    httpsUrl: `${parsed.protocol}//${parsed.host}/${pathname}`,
    host: parsed.host,
  };
}

function runGit(args: string[], cwd: string, input?: string): string | null {
  try {
    return execFileSync("git", args, {
      cwd,
      input,
      encoding: "utf8",
      timeout: 2500,
      stdio: ["pipe", "pipe", "ignore"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }).trim();
  } catch {
    return null;
  }
}

export function inferLocalGitRemote(cwd = process.cwd()): InferredGitRemote | null {
  let remoteUrl = runGit(["remote", "get-url", "origin"], cwd);
  if (!remoteUrl) {
    const remotes = runGit(["remote"], cwd);
    const firstRemote = remotes?.split(/\r?\n/).map((r) => r.trim()).find(Boolean);
    if (firstRemote) {
      remoteUrl = runGit(["remote", "get-url", "--", firstRemote], cwd);
    }
  }
  if (!remoteUrl) return null;
  return parseGitRemoteUrl(remoteUrl);
}

export function inferLocalGitAuth(remote: InferredGitRemote | null, cwd = process.cwd()): InferredGitAuth {
  // 1. Check http.extraheader (frequently used in Azure DevOps local/CI git configs)
  const extraHeader = runGit(["config", "--get-all", "http.extraheader"], cwd);
  if (extraHeader) {
    const authLine = extraHeader
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /^authorization:\s+/i.test(l));
    if (authLine) {
      const value = authLine.replace(/^authorization:\s+/i, "").trim();
      if (value) {
        return { authHeader: value, authMode: "extraheader" };
      }
    }
  }

  // 2. Query git's configured credential helper without interactive prompts
  if (remote?.httpsUrl) {
    let parsed: URL | null;
    try {
      parsed = new URL(remote.httpsUrl);
    } catch {
      parsed = null;
    }
    if (parsed) {
      const protocol = parsed.protocol.replace(/:$/, "");
      const path = parsed.pathname.replace(/^\/+/, "");
      const credInput = `protocol=${protocol}\nhost=${parsed.host}\npath=${path}\n\n`;
      const credOutput = runGit(["credential", "fill"], cwd, credInput);
      if (credOutput) {
        const passwordLine = credOutput
          .split(/\r?\n/)
          .find((l) => l.startsWith("password="));
        const password = passwordLine?.slice("password=".length).trim();
        if (password) {
          return { token: password };
        }
      }
    }
  }

  return {};
}
