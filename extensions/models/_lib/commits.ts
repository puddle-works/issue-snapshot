/**
 * Finds the commits on the default branch that name an issue, in the branch's
 * own history: GitHub links only some of them to the issue.
 *
 * @module
 */
import type { Asker } from "./ask.ts";
import type { Listing } from "./read.ts";

/** Commits on one page. */
const PAGE = 100;
/** Pages asked for side by side. */
const ROUND = 5;
/** The most pages one run reads. */
const MAX_PAGES = 10;
/** The most commits one run reads: the newest ones. */
export const MAX_COMMITS = PAGE * MAX_PAGES;

/** The commits that name one issue. */
export interface Named {
  count: number;
  /** True when older commits that name it may not have been read. */
  atLeast: boolean;
  latest: { sha: string; date: string } | null;
}
/** What the history says. */
export interface History {
  /** By issue number, for each issue asked about. */
  named: Map<number, Named>;
  /** How far back it was read, when that isn't to the oldest issue; else null. */
  readBackTo: string | null;
}

interface Commit {
  sha: string;
  message: string;
  /** The committer's date, which an amend or a rebase moves on. */
  date: string;
}
const FILTER =
  "[.[] | {sha: .sha, message: .commit.message, date: .commit.committer.date}]";

/**
 * The numbers of the issues of `repo` that a commit message names: as `#12`,
 * or as `owner/name#12` when that is `repo`. Of a range, `#12-#14`, both ends.
 */
export function numbersIn(message: string, repo: string): Set<number> {
  const numbers = new Set<number>();
  for (
    const [, before = "", number] of message.matchAll(
      /(?:(?<![\w./&#-])([\w./-]*)|(?<=#\d+[.-]{1,3}))#(\d+)(?!\w)/g,
    )
  ) {
    const named = before.includes("/")
      ? before.toLowerCase() === repo.toLowerCase()
      : !/\w$/.test(before);
    if (named) numbers.add(Number(number));
  }
  return numbers;
}

/**
 * Reads the default branch's history back to the oldest listed issue, or the
 * newest {@link MAX_COMMITS}. Null when a page could not be read.
 */
export async function readHistory(
  asker: Asker,
  { repo, head, issues }: Listing,
): Promise<History | null> {
  const commits: Commit[] = [];
  let whole = head === null || issues.length === 0;
  if (!whole) {
    const page = (n: number) =>
      asker.get<Commit[]>(
        `repos/${repo}/commits?sha=${head!.sha}&since=${
          issues[0].createdAt
        }&per_page=${PAGE}&page=${n}`,
        FILTER,
      );
    try {
      for (let first = 1; first <= MAX_PAGES && !whole; first += ROUND) {
        const pages = await Promise.all(
          Array.from({ length: ROUND }, (_, i) => page(first + i)),
        );
        commits.push(...pages.flat());
        whole = pages.at(-1)!.length < PAGE;
      }
    } catch {
      return null;
    }
  }
  const readBackTo = whole
    ? null
    : commits.reduce((d, c) => c.date < d ? c.date : d, commits[0].date);
  const named = new Map<number, Named>(issues.map((i) => [i.number, {
    count: 0,
    atLeast: readBackTo !== null && i.createdAt < readBackTo,
    latest: null,
  }]));
  const created = new Map(issues.map((i) => [i.number, i.createdAt]));
  for (const { sha, message, date } of commits) {
    for (const n of numbersIn(message, repo)) {
      const entry = named.get(n);
      // An older commit means something else by the number.
      if (!entry || date < created.get(n)!) continue;
      entry.count++;
      if (!entry.latest || date > entry.latest.date) {
        entry.latest = { sha, date };
      }
    }
  }
  return { named, readBackTo };
}
