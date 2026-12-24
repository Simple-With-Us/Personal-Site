export type RepoCode =
  | "ST"
  | "CT"
  | "UM"
  | "DD"
  | "AR"
  | "CL"
  | "PS"
  | "CTS"
  | "AFC"
  | "BF"
  | "OPS"
  | "CC"
  | "MM"
  | "HH"
  | "HR"
  | "CK"
  | "FL"
  | "SWU"
  | "shared"
  | "fleet"
  | "other";

export type DigestItem = {
  repo: RepoCode;
  title: string;
  href?: string;
  /** Addresses of links written inside the title, which shows only their text. */
  links?: string[];
  agent?: string;
};

export type DigestSection = {
  kind: "prs" | "opened" | "closed" | "effort";
  label: string;
  items: DigestItem[];
};

export type DigestDay = {
  date: string;
  summary?: string;
  sections: DigestSection[];
};

export type FleetDigest = {
  generated?: string;
  days: DigestDay[];
  source: string;
};

const REPO_MAP: Record<string, RepoCode> = {
  ST: "ST",
  CT: "CT",
  UM: "UM",
  DD: "DD",
  AR: "AR",
  CL: "CL",
  PS: "PS",
  CTS: "CTS",
  AFC: "AFC",
  AFL: "AFC",
  BF: "BF",
  OPS: "OPS",
  CC: "CC",
  MM: "MM",
  HH: "HH",
  HR: "HR",
  CK: "CK",
  C: "CK",
  CLUTCH: "CK",
  FL: "FL",
  FLL: "FL",
  SWU: "SWU",
  CODECAPS: "CC",
  MINIMAX: "MM",
  HOGHUNTER: "HH",
  HARNESS: "HR",
  shared: "CTS",
  fleet: "AFC",
  SHARED: "CTS",
  FLEET: "AFC",
};

const SECTION_MAP: Record<string, DigestSection["kind"]> = {
  "merged prs": "prs",
  "issues closed": "closed",
  "issues opened": "opened",
  "effort board": "effort",
};

function stripMd(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    // Emphasis only:  names such as snake_case keep their underscores.
    .replace(/(^|[^\w])_(.+?)_(?!\w)/g, "$1$2")
    .trim();
}

function httpsUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function parseItem(line: string): DigestItem | null {
  const raw = line.replace(/^-+\s*/, "").trim();
  if (!raw) return null;

  // A line opens with its app code in bold.  A code this page does not know
  // still comes off the title.
  const repoMatch = raw.match(/^\*\*([A-Z]{1,12})\*\*/i);
  const repoKey = repoMatch?.[1]?.toUpperCase() ?? "other";
  const repoCode = repoMatch?.[1] ?? "";
  // Own keys only, so a word such as "constructor" is not taken for a code.
  const repo = REPO_MAP[repoKey] ?? (Object.hasOwn(REPO_MAP, repoCode) ? REPO_MAP[repoCode] : "other");

  // Monet / Renoir / Fable collapse to Claude on personal site badges too
  const agentMatch = raw.match(
    /`(Monet|Renoir|Fable|Claude|Grok|Grok Bot|Codex|Cursor|AG|Gemini|Kimi|DeepSeek|DSH|MiniMax|MM|Muse|Sentry)[^`]*`/i,
  );
  let agent = agentMatch?.[1];
  if (agent && /^(monet|renoir|fable)$/i.test(agent)) {
    agent = "Claude";
  } else if (agent && /^(mm|minimax)$/i.test(agent)) {
    agent = "MiniMax";
  } else if (agent && /^(dsh|deepseek)$/i.test(agent)) {
    agent = "DeepSeek";
  } else if (agent && /^(ag|gemini)$/i.test(agent)) {
    agent = "Antigravity";
  }

  let title = raw
    .replace(
      /^\*\*[A-Z]{1,12}\*\*/i,
      "",
    )
    // The seat tags sit before the reference.  Code in the title itself stays.
    .replace(/^\s*(?:`[^`]+`\s*)+/, "")
    .replace(/_\(by [^)]+\)_/g, "")
    .replace(/^[:\s—-]+/, "")
    .trim();

  // A line opens with its pull request or issue:  [#12](url) or [ABC-12](url).
  // Every address stays in links, even one not shown as a link, so the page can
  // still hide rows that point somewhere private.
  const links: string[] = [];
  let href: string | undefined;
  title = title.replace(/^\[(#\d+|[A-Z][A-Z0-9]*-\d+)\]\(([^\s()]*)\)/, (_, label: string, url: string) => {
    links.push(url);
    href = httpsUrl(url);
    return label;
  });
  title = title.replace(/\[([^[\]]*)\]\(([a-z][a-z0-9+.-]*:[^\s()]*)\)/gi, (_, text: string, url: string) => {
    links.push(url);
    // A reference further along the line still links the row.
    if (/^(#\d+|[A-Z][A-Z0-9]*-\d+)$/.test(text)) href ??= httpsUrl(url);
    return text;
  });

  // Surface-level name cleanup for collapsed seats
  title = title
    .replace(/\bMonet\b/gi, "Claude")
    .replace(/\bRenoir\b/gi, "Claude")
    .replace(/\bFable\b/gi, "Claude");

  title = stripMd(title);
  if (!title) return null;

  return { repo, title, href, agent, ...(links.length > 0 ? { links } : {}) };
}

/** Parse fleet digest.md into structured days (latest-first). Stops after maxDays. */
export function parseFleetDigest(
  md: string,
  source: string,
  maxDays = 5,
): FleetDigest {
  const lines = md.split(/\r?\n/);
  const days: DigestDay[] = [];
  let generated: string | undefined;
  let current: DigestDay | null = null;
  let section: DigestSection | null = null;

  for (const line of lines) {
    if (!generated) {
      const gen = line.match(/Generated\s+(.+?)(?:\s*·|$)/i);
      if (gen) generated = gen[1]?.trim();
    }

    const dayMatch = line.match(/^##\s+(\d{4}-\d{2}-\d{2})\s*$/);
    if (dayMatch) {
      if (current) {
        days.push(current);
        if (days.length >= maxDays) {
          current = null;
          break;
        }
      }
      current = { date: dayMatch[1]!, sections: [] };
      section = null;
      continue;
    }

    if (!current) continue;

    const trimmed = line.trim();
    if (trimmed.startsWith("*") && trimmed.endsWith("*") && trimmed.includes("PR")) {
      current.summary = stripMd(trimmed.replace(/^\*|\*$/g, ""));
      continue;
    }

    const h3 = line.match(/^###\s+(.+)\s*$/);
    if (h3) {
      const label = h3[1]!.trim();
      const kind = SECTION_MAP[label.toLowerCase()] ?? "effort";
      section = { kind, label, items: [] };
      current.sections.push(section);
      continue;
    }

    if (line.startsWith("- ") && section) {
      if (section.items.length >= 40) continue;
      const item = parseItem(line);
      if (item) section.items.push(item);
    }
  }

  if (current && days.length < maxDays) days.push(current);

  return { generated, days, source };
}

export function repoLabel(code: RepoCode): string {
  switch (code) {
    case "ST":
      return "Socratic Trade";
    case "CT":
      return "Congress.Trade";
    case "UM":
      return "Usage Monitor";
    case "DD":
      return "DealDex.net";
    case "AR":
      return "Autorotate";
    case "CL":
      return "ContactLogo";
    case "PS":
      return "Personal Site";
    case "CTS":
    case "shared":
      return "congress-trading-shared";
    case "AFC":
    case "fleet":
      return "AI Fleet Coordinator";
    case "BF":
      return "BotFleet.app";
    case "OPS":
      return "Fleet Ops";
    case "CC":
      return "CodeCaps";
    case "MM":
      return "MiniMax Remote (retired)";
    case "HH":
      return "Hog Hunter";
    case "HR":
      return "Harness";
    case "CK":
      return "Clutch";
    case "FL":
      return "FleetLink";
    case "SWU":
      return "Simple With Us";
    default:
      return "Repo";
  }
}

export const DIGEST_URL =
  "https://simple-with-us.github.io/AI-Fleet-Coordinator/digest.md";
