import { GITHUB_REPO, NCA_VERSION } from "../consts";

export interface ReleaseInfo {
  version: string;
  tag: string;
  url: string;
  summary: string;
  publishedDate: string | null;
}

const FALLBACK: ReleaseInfo = {
  version: NCA_VERSION,
  tag: `v${NCA_VERSION}`,
  url: `${GITHUB_REPO}/releases/tag/v${NCA_VERSION}`,
  summary: "Adds recommended option markers for ask_question, fixes ACP question forms, and restructures the README.",
  publishedDate: "2026-12-06",
};

function cleanReleaseBody(body: string): string {
  const bullets = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("* ") || line.startsWith("- "))
    .map((line) =>
      line
        .replace(/^[-*]\s+/, "")
        .replace(/\s+by\s+@[\w-]+\s+in\s+https?:\/\/\S+/gi, "")
        .replace(/^(feat|fix|docs|chore|refactor)(\([^)]+\))?:\s*/i, "")
        .replace(/`/g, "")
        .trim(),
    )
    .filter((line) => line.length > 0 && !/^full changelog/i.test(line))
    .map((line) => line.charAt(0).toUpperCase() + line.slice(1))
    .slice(0, 2);

  if (bullets.length === 0) return FALLBACK.summary;
  const text = bullets.join(". ");
  return text.endsWith(".") ? text : `${text}.`;
}

/**
 * Fetches the matching GitHub release notes at build time with a tight timeout.
 * Falls back to static verified v0.69.0 copy if GitHub is unreachable or rate-limited.
 */
export async function getLatestReleaseInfo(): Promise<ReleaseInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(
      `https://api.github.com/repos/madebyaris/native-cli-ai/releases/tags/v${NCA_VERSION}`,
      {
        signal: controller.signal,
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "nca-cli-web-build",
        },
      },
    );
    if (!res.ok) return FALLBACK;
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      published_at?: string;
    };
    const tag = data.tag_name ?? FALLBACK.tag;
    return {
      version: tag.replace(/^v/, ""),
      tag,
      url: data.html_url ?? FALLBACK.url,
      summary: data.body ? cleanReleaseBody(data.body) : FALLBACK.summary,
      publishedDate: data.published_at ? data.published_at.slice(0, 10) : FALLBACK.publishedDate,
    };
  } catch {
    return FALLBACK;
  } finally {
    clearTimeout(timer);
  }
}
