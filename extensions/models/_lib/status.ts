/**
 * Reads one issue: its state, what closed it, and the pull requests linked to
 * it. It asks for no title, text or author, so none is ever kept.
 *
 * @module
 */
import type { Asker, AskError } from "./ask.ts";
import type { NotRead } from "./read.ts";
import type { StatusReport } from "./schema.ts";

/** What closed an issue. */
export type Closer = NonNullable<StatusReport["closedBy"]>;
/** A pull request linked to an issue. */
export type Linked = StatusReport["linked"][number];

/** An issue, as GitHub has it. */
export interface IssueStatus {
  kind: "issue";
  repo: string;
  number: number;
  state: "open" | "closed";
  /** GitHub's reason, such as COMPLETED; null when it gives none. */
  reason: string | null;
  closedAt: string | null;
  /** Null when it is open. */
  closedBy: Closer | null;
  linked: Linked[];
  /** Linked pull requests that could not be read. */
  linkedLeft: number;
  reopenedAt: string | null;
}
/** A pull request, whose number was asked about as an issue's. */
export interface PullStatus {
  kind: "pull-request";
  repo: string;
  number: number;
  state: "open" | "closed" | "merged";
  mergedAt: string | null;
  mergeCommit: string | null;
}
/** A number or a repository that can't be read. */
export type Missing =
  | { kind: "no-such-number"; repo: string; number: number }
  | { kind: "no-such-repo" | "unreadable"; number: number; why: NotRead };
/** What was found under a number. */
export type Status = IssueStatus | PullStatus | Missing;

interface Repo {
  nameWithOwner: string;
}
type State = "OPEN" | "CLOSED" | "MERGED";
interface LinkedNode {
  number: number;
  state: State;
  mergedAt: string | null;
  baseRefName: string;
  mergeCommit: { oid: string } | null;
  repository: Repo & { defaultBranchRef: { name: string } | null };
}
interface CloserNode {
  __typename: string;
  oid?: string;
  number?: number;
  repository?: Repo;
}
interface IssueNode {
  __typename: "Issue";
  number: number;
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
  closedAt: string | null;
  repository: Repo;
  linked: { totalCount: number; nodes: Array<LinkedNode | null> };
  closed: { nodes: Array<{ closer: CloserNode | null } | null> };
  reopened: { nodes: Array<{ createdAt: string } | null> };
}
interface PullNode {
  __typename: "PullRequest";
  number: number;
  pullState: State;
  mergedAt: string | null;
  mergeCommit: { oid: string } | null;
  repository: Repo;
}

// A project's closer is asked only for its kind: more needs a scope that gh's
// sign-in may lack. Without includeClosedPrs GitHub leaves out linked pull
// requests that were closed without merging.
const query = (number: number) =>
  `query Status($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    issueOrPullRequest(number: ${number}) {
      __typename
      ... on Issue {
        number state stateReason closedAt repository { nameWithOwner }
        linked: closedByPullRequestsReferences(first: 100, includeClosedPrs: true) {
          totalCount
          nodes { number state mergedAt baseRefName mergeCommit { oid } repository { nameWithOwner defaultBranchRef { name } } }
        }
        closed: timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) {
          nodes { ... on ClosedEvent { closer {
            __typename
            ... on Commit { oid repository { nameWithOwner } }
            ... on PullRequest { number repository { nameWithOwner } }
          } } }
        }
        reopened: timelineItems(last: 1, itemTypes: [REOPENED_EVENT]) { nodes { ... on ReopenedEvent { createdAt } } }
      }
      ... on PullRequest {
        number pullState: state mergedAt mergeCommit { oid } repository { nameWithOwner }
      }
    }
  }
}`;

const lower = <S extends State>(state: S) =>
  state.toLowerCase() as Lowercase<S>;

function closer(
  node: { closer: CloserNode | null } | null | undefined,
  refused: boolean,
): Closer {
  const none = { repo: null, number: null, sha: null };
  if (refused) return { kind: "unreadable", ...none };
  if (!node) return { kind: "not-told", ...none };
  const by = node.closer;
  if (by === null) return { kind: "hand", ...none };
  const repo = by.repository?.nameWithOwner ?? null;
  switch (by.__typename) {
    case "Commit":
      return { ...none, kind: "commit", repo, sha: by.oid ?? null };
    case "PullRequest":
      return { ...none, kind: "pull-request", repo, number: by.number ?? null };
    case "ProjectV2":
      return { kind: "project", ...none };
    default:
      return { kind: "not-told", ...none };
  }
}

/** What an error in part of an issue's answer is about; null when it's more. */
function about({ path }: AskError): "closer" | number | null {
  const [a, b, part, nodes, at] = path ?? [];
  if (
    a !== "repository" || b !== "issueOrPullRequest" || nodes !== "nodes" ||
    typeof at !== "number"
  ) return null;
  return part === "closed" ? "closer" : part === "linked" ? at : null;
}

/** Reads what `number` is in `owner/name`, with one query. */
export async function readStatus(
  asker: Asker,
  owner: string,
  name: string,
  number: number,
): Promise<Status> {
  const repo = `${owner}/${name}`;
  const { data, errors, problem } = await asker.query<{
    repository:
      | Repo & { issueOrPullRequest: IssueNode | PullNode | null }
      | null;
  }>(query(number), { owner, name });
  const r = data?.repository;
  const node = r?.issueOrPullRequest;
  const has = (type: string) => errors.some((e) => e.type === type);
  if (r && !node && has("NOT_FOUND")) {
    return { kind: "no-such-number", repo: r.nameWithOwner, number };
  }
  if (!r && has("NOT_FOUND")) {
    const why = { status: "not-found", repo, reason: problem } as const;
    return { kind: "no-such-repo", number, why };
  }
  if (!r && has("FORBIDDEN")) {
    const why = { status: "unreadable", repo, reason: problem } as const;
    return { kind: "unreadable", number, why };
  }
  const parts = errors.map(about);
  if (!node || (problem && (parts.length === 0 || parts.includes(null)))) {
    throw new Error(
      `gh could not read issue ${number} in ${repo}: ${problem || "no answer"}`,
    );
  }
  if (node.__typename === "PullRequest") {
    return {
      kind: "pull-request",
      repo: node.repository.nameWithOwner,
      number: node.number,
      state: lower(node.pullState),
      mergedAt: node.mergedAt,
      mergeCommit: node.mergeCommit?.oid ?? null,
    };
  }
  const linked = node.linked.nodes.flatMap((p, i): Linked[] =>
    p === null || parts.includes(i) ? [] : [{
      repo: p.repository.nameWithOwner,
      number: p.number,
      state: lower(p.state),
      mergedAt: p.mergedAt,
      into: p.baseRefName === p.repository.defaultBranchRef?.name
        ? null
        : p.baseRefName,
      mergeCommit: p.mergeCommit?.oid ?? null,
    }]
  );
  const closed = node.state === "CLOSED";
  return {
    kind: "issue",
    repo: node.repository.nameWithOwner,
    number: node.number,
    state: lower(node.state),
    // A reopened issue has a reason too, which says nothing of a fix.
    reason: closed ? node.stateReason : null,
    closedAt: closed ? node.closedAt : null,
    closedBy: closed
      ? closer(node.closed.nodes.at(-1), parts.includes("closer"))
      : null,
    linked,
    linkedLeft: node.linked.totalCount - linked.length,
    reopenedAt: node.reopened.nodes.at(-1)?.createdAt ?? null,
  };
}
