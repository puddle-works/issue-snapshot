/**
 * Finds the issues opened, closed and reopened since the previous snapshot,
 * from GitHub's own dates. Which issues are among the listed ones is never
 * used: an issue moves in and out of the oldest 100 without being opened or
 * closed.
 *
 * @module
 */
import type { Answer, Asker } from "./ask.ts";

/** The most pages of 100 issues one run reads of each list. */
export const MAX_PAGES = 3;

/** An issue that changed. */
export interface Changed {
  number: number;
  title: string;
  /** Opened and closed, both since the previous snapshot. */
  both: boolean;
}
/** What changed, or null fields when it could not be read. */
export interface Changes {
  opened: Changed[];
  closed: Changed[];
  reopened: Changed[];
  /** True when there were more changes than were read. */
  partial: boolean;
}

interface Node {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  createdAt: string;
  closedAt: string | null;
  reopened: { nodes: Array<{ createdAt: string }> };
}
interface Page {
  repository: {
    issues: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: Node[];
    };
  } | null;
}

// Oldest update first: an issue that is updated while a page is read moves to
// the end, where it is still read, and none is skipped.
const query = (operation: string, state: string) =>
  `query ${operation}($owner: String!, $name: String!, $since: DateTime!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(states: ${state}, first: 100, after: $after, filterBy: { since: $since }, orderBy: { field: UPDATED_AT, direction: ASC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number title state createdAt closedAt
        reopened: timelineItems(last: 1, itemTypes: [REOPENED_EVENT]) { nodes { ... on ReopenedEvent { createdAt } } }
      }
    }
  }
}`;
const OPEN = query("OpenSince", "OPEN");
const CLOSED = query("ClosedSince", "CLOSED");

/** Reads one list; null when not even its first page could be read. */
async function readUpdated(
  asker: Asker,
  text: string,
  vars: Record<string, string>,
): Promise<{ nodes: Node[]; whole: boolean } | null> {
  const nodes: Node[] = [];
  let after: string | null = null;
  for (let n = 0; n < MAX_PAGES; n++) {
    try {
      const answer: Answer<Page> = await asker.query<Page>(
        text,
        after === null ? vars : { ...vars, after },
      );
      const issues = answer.data?.repository?.issues;
      if (answer.problem || !issues) throw new Error(answer.problem);
      nodes.push(...issues.nodes);
      if (!issues.pageInfo.hasNextPage) return { nodes, whole: true };
      after = issues.pageInfo.endCursor;
    } catch {
      return n === 0 ? null : { nodes, whole: false };
    }
  }
  return { nodes, whole: false };
}

/**
 * What happened from `from` up to, not including, `to`. Null when it could not
 * be read at all. What happened from `to` on is left to the next run, which
 * starts there.
 */
export async function readChanges(
  asker: Asker,
  repo: string,
  from: string,
  to: string,
): Promise<Changes | null> {
  const [owner, name] = repo.split("/");
  const vars = { owner, name, since: from };
  const [open, closed] = await Promise.all([
    readUpdated(asker, OPEN, vars),
    readUpdated(asker, CLOSED, vars),
  ]);
  if (!open || !closed) return null;
  const within = (date: string | null | undefined) =>
    !!date && date >= from && date < to;
  // By number: a repeat is dropped, and of two states the later read wins.
  const issues = new Map(
    [...open.nodes, ...closed.nodes].map((i) => [i.number, i]),
  );
  const changes: Changes = {
    opened: [],
    closed: [],
    reopened: [],
    partial: !open.whole || !closed.whole,
  };
  for (const i of [...issues.values()].sort((a, b) => a.number - b.number)) {
    const { number, title } = i;
    const opened = within(i.createdAt);
    const shut = i.state === "CLOSED" && within(i.closedAt);
    if (opened) changes.opened.push({ number, title, both: shut });
    if (shut) changes.closed.push({ number, title, both: opened });
    if (
      !opened && i.state === "OPEN" &&
      within(i.reopened.nodes.at(-1)?.createdAt)
    ) changes.reopened.push({ number, title, both: false });
  }
  return changes;
}
