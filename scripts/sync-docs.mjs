#!/usr/bin/env node
/**
 * Fetches markdown, install script, and version from madebyaris/native-cli-ai.
 * Run: npm run sync-docs
 *
 * Env:
 *   NCA_DOCS_REF  — docs base URL (default: main branch documentation/)
 *   NCA_REF       — git ref for install.sh / Cargo.toml (default: main)
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const OUT = join(ROOT, "src", "content", "docs");
const INSTALL_OUT = join(ROOT, "public", "install");
const CONSTS_PATH = join(ROOT, "src", "consts.ts");
const PACKAGE_PATH = join(ROOT, "package.json");

const REF = process.env.NCA_REF?.trim() || "main";
const RAW = `https://raw.githubusercontent.com/madebyaris/native-cli-ai/${REF}`;
const BASE =
  process.env.NCA_DOCS_REF?.trim() || `${RAW}/docs/documentation`;

/** @type {{ file: string; out?: string; title: string; seoTitle: string; heading: string; description: string; order: number }[]} */
const DOCS = [
  {
    file: "index.md",
    out: "overview.md",
    title: "Overview",
    seoTitle: "What is nca? A terminal AI coding agent in Rust",
    heading: "nca, a terminal AI coding agent",
    description:
      "nca is a free, open source AI coding agent for the terminal, built as one Rust binary. See what it does, how to install it, and which guide to read.",
    order: 0,
  },
  {
    file: "getting-started.md",
    title: "Getting Started",
    seoTitle: "nca quick start: install, add a key, first run",
    heading: "Get started with nca",
    description:
      "Install nca on macOS, Linux, or Windows, set your model provider's API key, and run your first task. Start with one command or a release archive.",
    order: 1,
  },
  {
    file: "commands.md",
    title: "Commands",
    seoTitle: "nca commands: run, spawn, attach, logs, and flags",
    heading: "nca commands and flags",
    description:
      "Every nca command and flag: run a one-shot task, spawn a background session, then check status, read logs, or attach. Includes models and doctor.",
    order: 2,
  },
  {
    file: "interactive-mode.md",
    title: "Interactive Mode",
    seoTitle: "nca TUI: slash commands and keyboard shortcuts",
    heading: "Slash commands and shortcuts in the nca TUI",
    description:
      "Use the nca full-screen terminal UI or line REPL: slash commands, keyboard shortcuts, the command palette, prompt history, and pasting images.",
    order: 3,
  },
  {
    file: "configuration.md",
    title: "Configuration",
    seoTitle: "nca config.toml: settings, paths, and variables",
    heading: "Configure nca",
    description:
      "Where nca reads settings: config.toml files, workspace overrides, data paths, context compaction, and the environment variables that change a run.",
    order: 4,
  },
  {
    file: "providers.md",
    title: "Providers",
    seoTitle: "nca providers: OpenAI, Anthropic, or your own API",
    heading: "Connect a model provider",
    description:
      "Set up nca with MiniMax, Command Code, OpenAI, Anthropic, OpenRouter, Alibaba DashScope, or a custom endpoint. Keys, model names, and base URLs.",
    order: 5,
  },
  {
    file: "tools.md",
    title: "Tools",
    seoTitle: "nca tools: files, search, shell, web, and MCP",
    heading: "Tools nca can use",
    description:
      "The tools nca can call as it works: read and edit files, search code, run shell commands, browse the web, ask you, start subagents, and use MCP.",
    order: 6,
  },
  {
    file: "sessions.md",
    title: "Sessions",
    seoTitle: "nca sessions: spawn, attach, and resume a job",
    heading: "Background sessions in nca",
    description:
      "Run a coding job in the background with nca spawn. Check its status, read its logs, attach to it, or resume it later. Every session is saved to disk.",
    order: 7,
  },
  {
    file: "permissions.md",
    title: "Permissions",
    seoTitle: "nca permissions: what runs without asking",
    heading: "When nca asks for permission",
    description:
      "nca runs ordinary commands without asking. It stops and waits for you before a delete, sudo, git push, global install, screen capture, or MCP tool.",
    order: 8,
  },
  {
    file: "skills.md",
    title: "Skills",
    seoTitle: "nca skills: install and write SKILL.md files",
    heading: "Add skills to nca",
    description:
      "Find, install, and write nca skills as SKILL.md files. nca loads them from AGENTS.md, your workspace, your user folder, and its built-in set.",
    order: 9,
  },
  {
    file: "advanced.md",
    title: "Advanced",
    seoTitle: "nca headless: subagents, worktrees, and NDJSON",
    heading: "Run nca headless",
    description:
      "Script nca for CI and orchestration with JSON and NDJSON output, subagents in git worktrees, MCP servers, hooks, and the Unix socket protocol.",
    order: 10,
  },
  {
    file: "acp.md",
    title: "Desktop Clients",
    seoTitle: "nca acp: use nca in Agent Client Protocol apps",
    heading: "Use nca in desktop apps with ACP",
    description:
      "Run nca acp to use nca inside T3 Code, Troupe, Zed, or any Agent Client Protocol app, with streamed replies, tool approvals, and a model picker.",
    order: 11,
  },
];

function escapeYaml(s) {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * The published install path is a binary. Keep the Rust toolchain on the
 * source-build section when upstream still lists it as a prerequisite.
 * @param {string} file
 * @param {string} md
 */
function preferBinaryInstall(file, md) {
  if (file !== "getting-started.md") return md;
  const rustBullet =
    "- **Rust toolchain** — install via [rustup](https://rustup.rs/) (edition 2024, stable channel)\n";
  if (!md.includes(rustBullet)) return md;
  let next = md.replace(rustBullet, "");
  const marker = "### Build from Source\n\n";
  const note =
    "### Build from Source\n\nThe install script and the release archives ship a binary. Build from source needs the Rust toolchain (edition 2024, stable) from [rustup](https://rustup.rs/).\n\n";
  if (next.includes(marker) && !next.includes("Build from source needs the Rust toolchain")) {
    next = next.replace(marker, note);
  }
  return next;
}

/**
 * Keenable sponsors nca with free search. Credit it where readers set up search.
 * @param {string} file
 * @param {string} md
 */
function creditKeenable(file, md) {
  const credit =
    "Keenable ([keenable.ai](https://keenable.ai)) sponsors nca by providing its search API free of charge.";
  const anchors = {
    "configuration.md": "### Search backends\n\n",
    "tools.md": "**Behavior:** Tries Keenable's keyless search API first",
  };
  const anchor = anchors[file];
  if (!anchor || !md.includes(anchor) || md.includes(credit)) return md;
  return file === "tools.md"
    ? md.replace(anchor, `${credit}\n\n${anchor}`)
    : md.replace(anchor, `${anchor}${credit}\n\n`);
}

/**
 * Picker search accepts a regex as of 0.66.0. Upstream docs still say "type to filter".
 * @param {string} file
 * @param {string} md
 */
function notePickerSearch(file, md) {
  if (file !== "interactive-mode.md") return md;
  const para =
    "Press `Ctrl+P` to open the command palette — a searchable list of all available commands. Type to filter, use `↑`/`↓` to navigate, and `Enter` to execute.";
  const note =
    "That filter, and the filters in the model, session, branch, and provider pickers, is a regex. A pattern the regex parser rejects falls back to a case-insensitive substring match.";
  if (!md.includes(para) || md.includes(note)) return md;
  return md.replace(para, `${para}\n\n${note}`);
}

/**
 * Upstream overview and getting-started still list five providers.
 * @param {string} file
 * @param {string} md
 */
function mentionAlibaba(file, md) {
  if (file !== "overview.md" && file !== "getting-started.md" && file !== "index.md") return md;
  return md
    .replace("OpenRouter, and custom endpoints", "OpenRouter, Alibaba DashScope, and custom endpoints")
    .replace("OpenRouter, or any compatible endpoint", "OpenRouter, Alibaba DashScope, or any compatible endpoint")
    .replace(
      "LLM provider setup — MiniMax, Anthropic, OpenAI, OpenRouter",
      "LLM provider setup — MiniMax, Anthropic, OpenAI, OpenRouter, Alibaba DashScope",
    );
}

/**
 * Upstream overview still lists an old v0.5 release line. Keep it aligned with Cargo.toml.
 * @param {string} file
 * @param {string} md
 * @param {string} version
 */
function syncOverviewVersion(file, md, version) {
  if (file !== "index.md" && file !== "overview.md") return md;
  return md.replace(/\*\*Current release:\s*v[0-9.]+\*\*/i, `**Current release: v${version}**`);
}

/**
 * Termul is now Troupe (https://usetroupe.dev). Upstream docs still use the old name.
 * @param {string} md
 */
function renameTroupe(md) {
  return md
    .replace(
      /- \*\*Termul\*\* [^\n]*/,
      '- **[Troupe](https://usetroupe.dev/)** (formerly Termul): Settings → Agents → Add custom agent, then paste `{"name": "nca", "command": "nca", "args": ["acp"]}`.',
    )
    .replace(/\bTermul\b(?!\))/g, "Troupe");
}

/**
 * The overview is a landing page from search, so it opens with a plain answer.
 * @param {string} file
 * @param {string} md
 */
function plainOverview(file, md) {
  if (file !== "index.md") return md;
  return md
    .replace(
      /^A native-first, Rust-powered AI coding assistant[^\n]*$/m,
      "nca is a free, open source AI coding agent that runs in your terminal. It is one Rust binary for macOS, Linux, and Windows. To try it, [install nca](/get-started/) and set your model provider's API key.",
    )
    .replace("MiniMax, Anthropic, OpenAI, OpenRouter, Alibaba DashScope, and custom endpoints", "MiniMax, Command Code, Anthropic, OpenAI, OpenRouter, Alibaba DashScope, and custom endpoints");
}

/** @param {string} md */
function rewriteLinks(md) {
  return md.replace(/\]\(\.\/([^)]+\.md)(#[^)]*)?\)/g, (_, path, hash) => {
    const slug = path.replace(/\.md$/, "");
    const mapped = slug === "index" ? "overview" : slug;
    const frag = hash ?? "";
    return `](/docs/${mapped}${frag})`;
  });
}

async function fetchVersion() {
  const url = `${RAW}/Cargo.toml`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed ${url}: HTTP ${res.status}`);
  const m = (await res.text()).match(/^version\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"/m);
  if (!m) throw new Error("Could not parse version from Cargo.toml");
  return m[1];
}

/**
 * @param {string} path
 * @param {string} version
 */
async function bumpConstsVersion(path, version) {
  const src = await readFile(path, "utf8");
  const next = src.replace(
    /export const NCA_VERSION = "[^"]+";/,
    `export const NCA_VERSION = "${version}";`,
  );
  if (next === src) {
    console.warn("consts.ts: NCA_VERSION pattern not found or already matching");
  }
  await writeFile(path, next, "utf8");
  console.log("Updated", "src/consts.ts", "→", version);
}

/**
 * @param {string} path
 * @param {string} version
 */
async function bumpPackageVersion(path, version) {
  const pkg = JSON.parse(await readFile(path, "utf8"));
  pkg.version = version;
  await writeFile(path, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
  console.log("Updated", "package.json", "→", version);
}

async function syncInstall() {
  const url = `${RAW}/install.sh`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed ${url}: HTTP ${res.status}`);
  let body = await res.text();
  // Keep the EXIT-trap-safe tmpdir pattern used by the site install endpoint
  if (!body.includes("tmpdir=\"$(mktemp -d)\"")) {
    throw new Error("Unexpected install.sh shape");
  }
  // Prefer the site's set -u-safe trap if upstream uses local tmpdir
  if (body.includes("local platform target_url tmpdir archive")) {
    body = body
      .replace(
        "local platform target_url tmpdir archive\n\n    info \"Installing",
        "local platform target_url archive\n    # Global tmpdir: EXIT trap runs after main returns (local would be unset with set -u).\n    tmpdir=\"$(mktemp -d)\"\n    trap 'rm -rf \"${tmpdir:-}\"' EXIT\n\n    info \"Installing",
      )
      .replace(/\n\s*tmpdir="\$\(mktemp -d\)"\n\s*trap 'rm -rf "\$tmpdir"' EXIT\n/, "\n");
  }
  await writeFile(INSTALL_OUT, body, "utf8");
  console.log("Wrote", "public/install");
  return fetchVersion();
}

async function syncDocs(version) {
  await mkdir(OUT, { recursive: true });
  for (const d of DOCS) {
    const url = `${BASE}/${d.file}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed ${url}: HTTP ${res.status}`);
    }
    let body = await res.text();
    body = rewriteLinks(body);
    body = preferBinaryInstall(d.file, body);
    body = creditKeenable(d.file, body);
    body = notePickerSearch(d.file, body);
    body = mentionAlibaba(d.file, body);
    body = syncOverviewVersion(d.file, body, version);
    body = plainOverview(d.file, body);
    body = renameTroupe(body);
    body = body.replace(/^# .*$/m, `# ${d.heading}`);
    const outFile = d.out ?? d.file;
    const fm = `---
title: "${escapeYaml(d.title)}"
seoTitle: "${escapeYaml(d.seoTitle)}"
description: "${escapeYaml(d.description)}"
sidebarOrder: ${d.order}
---

`;
    await writeFile(join(OUT, outFile), fm + body, "utf8");
    console.log("Wrote", outFile);
  }
}

async function main() {
  const version = await syncInstall();
  await bumpConstsVersion(CONSTS_PATH, version);
  await bumpPackageVersion(PACKAGE_PATH, version);
  await syncDocs(version);
  console.log(`\nSynced upstream @ ${REF} → v${version}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
