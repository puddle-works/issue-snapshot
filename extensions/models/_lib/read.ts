/**
 * Reads one repository's open issues, the pull requests that close or mention
 * them, and when they were last reopened.
 *
 * @module
 */
import type { Asker } from "./ask.ts";

/** The most open issues one run lists: the oldest ones. */
export const MAX_ISSUES = 100;
/**
 * How many issues one query asks the pull requests of. Ten side by side were
 * answered 2 s sooner than 25 for a busy repository.
 */
export const BATCH = 10;

/** An open issue, as GitHub has it. */
export interface Issue {
  /** GitHub's id for it, to ask more about it. */
  id: string;
  number: number;
  title: string;
  /** Null when the account is gone. */
  author: string | null;
  createdAt: string;
  updatedAt: string;
  labels: string[];
  /** How many labels it has, which can be more than were read. */
  labelCount: number;
  comments: number;
}

/** A repository and its open issues. */
export interface Listing {
  status: "found";
  /** GitHub's number for the repository, which stays when it is renamed. */
  id: number;
  /** Its current owner/name. */
  repo: string;
  /** The default branch and its newest commit; null for an empty repository. */
  head: { branch: string; sha: string } | null;
  /** How many issues are open. */
  total: number;
  /** The oldest of them, oldest first. */
  issues: Issue[];
  /**
   * A moment, by GitHub's clock, that is surely before the list was read: the
   * next run compares from here.
   */
  since: string;
  /** Now, by GitHub's clock. */
  now: string;
}

/** A repository whose issues can't be read, and why. */
export interface NotRead {
  status: "not-found" | "unreadable" | "no-issues";
  repo: string;
  /** GitHub's reason, for one that is unreadable. */
  reason: string;
}

/** A pull request, as an issue refers to it. */
export interface Pull {
  repo: string;
  number: number;
  state: "open" | "closed" | "merged";
  mergedAt: string | null;
  /** The branch it is for, when that isn't its repository's default one. */
  into: string | null;
}

/** The pull requests of one issue. */
export interface Details {
  closing: Pull[];
  /** How many closing pull requests were not read. */
  closingLeft: number;
  /** Pull requests that mention it and don't close it. */
  mentions: Pull[];
  /** True when it has more references than were read. */
  moreMentions: boolean;
  reopenedAt: string | null;
}

/**
 * Taken off GitHub's clock for {@link Listing.since}: a change can show up in
 * GitHub's answers some seconds after the time it gives it.
 */
export const MARGIN_MS = 10_000;

const REPO = /^([A-Za-z0-9][A-Za-z0-9_-]{0,99})\/([A-Za-z0-9._-]{1,100})$/;

const LIST = `query List($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    databaseId nameWithOwner hasIssuesEnabled
    defaultBranchRef { name target { oid } }
    issues(states: OPEN, first: ${MAX_ISSUES}, orderBy: { field: CREATED_AT, direction: ASC }) {
      totalCount
      nodes {
        id number title createdAt updatedAt author { login }
        labels(first: 20) { totalCount nodes { name } } comments { totalCount }
      }
    }
  }
}`;

interface ListNode {
  databaseId: number;
  nameWithOwner: string;
  hasIssuesEnabled: boolean;
  defaultBranchRef: { name: string; target: { oid: string } } | null;
  issues: {
    totalCount: number;
    nodes: Array<{
      id: string;
      number: number;
      title: string;
      createdAt: string;
      updatedAt: string;
      author: { login: string } | null;
      labels: { totalCount: number; nodes: Array<{ name: string }> } | null;
      comments: { totalCount: number };
    }>;
  };
}

/** `ms` as GitHub writes a time: in UTC, to the second. */
const stamp = (ms: number) =>
  new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");

/** The owner and name in `text`, or an error that says what it should be. */
export function parseRepo(text: string): [owner: string, name: string] {
  const m = text.match(REPO);
  if (!m || m[2] === "." || m[2] === "..") {
    throw new Error(
      `repo must be a GitHub owner/name, like octocat/hello-world, not ${
        JSON.stringify(text)
      }`,
    );
  }
  return [m[1], m[2]];
}

/** Reads a repository's open issues, the oldest first. */
export async function readList(
  asker: Asker,
  owner: string,
  name: string,
): Promise<Listing | NotRead> {
  const repo = `${owner}/${name}`;
  const before = asker.elapsed();
  const { data, errors, date, problem } = await asker.query<
    { repository: ListNode | null }
  >(LIST, { owner, name }, true);
  const took = asker.elapsed() - before;
  for (
    const [type, status] of [
      ["NOT_FOUND", "not-found"],
      ["FORBIDDEN", "unreadable"],
    ] as const
  ) {
    if (!data?.repository && errors.some((e) => e.type === type)) {
      return { status, repo, reason: problem };
    }
  }
  const r = data?.repository;
  if (problem || !r) {
    throw new Error(`gh could not read ${repo}: ${problem || "no answer"}`);
  }
  if (!r.hasIssuesEnabled) {
    return { status: "no-issues", repo: r.nameWithOwner, reason: "" };
  }
  if (date === null) {
    throw new Error(`gh could not read ${repo}: GitHub's answer has no date`);
  }
  return {
    status: "found",
    id: r.databaseId,
    repo: r.nameWithOwner,
    head: r.defaultBranchRef && {
      branch: r.defaultBranchRef.name,
      sha: r.defaultBranchRef.target.oid,
    },
    total: r.issues.totalCount,
    issues: r.issues.nodes.map((i) => ({
      id: i.id,
      number: i.number,
      title: i.title,
      author: i.author?.login ?? null,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      labels: i.labels?.nodes.map((l) => l.name) ?? [],
      labelCount: i.labels?.totalCount ?? 0,
      comments: i.comments.totalCount,
    })),
    since: stamp(date - took - MARGIN_MS),
    now: stamp(date),
  };
}

const PULL =
  "number state mergedAt baseRefName repository { nameWithOwner defaultBranchRef { name } }";
const DETAILS = `... on Issue {
      closing: closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { totalCount nodes { ${PULL} } }
      mentions: timelineItems(last: 50, itemTypes: [CROSS_REFERENCED_EVENT]) {
        pageInfo { hasPreviousPage }
        nodes { ... on CrossReferencedEvent { source { ... on PullRequest { ${PULL} } } } }
      }
      reopened: timelineItems(last: 1, itemTypes: [REOPENED_EVENT]) { nodes { ... on ReopenedEvent { createdAt } } }
    }`;

interface PullNode {
  number: number;
  state: "OPEN" | "CLOSED" | "MERGED";
  mergedAt: string | null;
  baseRefName: string;
  repository: {
    nameWithOwner: string;
    defaultBranchRef: { name: string } | null;
  };
}
interface DetailsNode {
  closing: { totalCount: number; nodes: Array<PullNode | null> };
  mentions: {
    pageInfo: { hasPreviousPage: boolean };
    nodes: Array<{ source?: Partial<PullNode> | null } | null>;
  };
  reopened: { nodes: Array<{ createdAt: string }> };
}

const pull = (p: PullNode): Pull => ({
  repo: p.repository.nameWithOwner,
  number: p.number,
  state: p.state.toLowerCase() as Pull["state"],
  mergedAt: p.mergedAt,
  into: p.baseRefName === p.repository.defaultBranchRef?.name
    ? null
    : p.baseRefName,
});
const key = (p: Pull) => `${p.repo}#${p.number}`;

/** One issue's pull requests, or null when GitHub's answer lacks some. */
function details(n: DetailsNode | null | undefined): Details | null {
  if (!n?.closing || !n.mentions || !n.reopened) return null;
  const closing = n.closing.nodes.filter((p) => p !== null).map(pull);
  const seen = new Set(closing.map(key));
  const mentions: Pull[] = [];
  for (const event of n.mentions.nodes) {
    // A mention by an issue has no number here: only a pull request's is asked.
    if (event?.source?.number === undefined) continue;
    const p = pull(event.source as PullNode);
    if (seen.has(key(p))) continue;
    seen.add(key(p));
    mentions.push(p);
  }
  return {
    closing,
    closingLeft: n.closing.totalCount - closing.length,
    mentions,
    moreMentions: n.mentions.pageInfo.hasPreviousPage,
    reopenedAt: n.reopened.nodes.at(-1)?.createdAt ?? null,
  };
}

/** Reads one batch; null for each issue that could not be read. */
async function readBatch(
  asker: Asker,
  issues: Issue[],
): Promise<Array<Details | null>> {
  const none = issues.map(() => null);
  try {
    const { data, errors, problem } = await asker.query<
      { nodes: Array<DetailsNode | null> }
    >(
      `query Details { nodes(ids: ${
        JSON.stringify(issues.map((i) => i.id))
      }) { ${DETAILS} } }`,
    );
    if (!data?.nodes || (problem && errors.length === 0)) return none;
    const hit = new Set<unknown>();
    for (const { path } of errors) {
      // An error that isn't about one issue can be about any of them.
      if (path?.[0] !== "nodes" || typeof path[1] !== "number") return none;
      hit.add(path[1]);
    }
    return issues.map((_, i) => hit.has(i) ? null : details(data.nodes[i]));
  } catch {
    return none;
  }
}

/**
 * Reads the pull requests of these issues, in batches side by side: one large
 * query is refused for busy repositories. Null for an issue not read.
 */
export async function readDetails(
  asker: Asker,
  issues: Issue[],
): Promise<Array<Details | null>> {
  const batches: Issue[][] = [];
  for (let i = 0; i < issues.length; i += BATCH) {
    batches.push(issues.slice(i, i + BATCH));
  }
  return (await Promise.all(batches.map((b) => readBatch(asker, b)))).flat();
}
