/**
 * Judges whether an issue is done, and writes the answer as text.
 *
 * @module
 */
import { MAX_LISTED, unavailable } from "./answer.ts";
import type { StatusReport } from "./schema.ts";
import type { Closer, IssueStatus, Linked, Status } from "./status.ts";
import { clean } from "./text.ts";

/** What is said when no pull request is linked, as the recipe's `empty` is. */
export const NONE_LINKED = "No pull request is linked to this issue.";

const on = (date: string | null) =>
  date === null ? "" : ` on ${date.slice(0, 10)}`;
const commit = (sha: string | null) =>
  sha === null
    ? "merge commit not given"
    : `merge commit ${clean(sha).slice(0, 7)}`;
const pulls = (n: number) => `${n} linked pull request${n === 1 ? "" : "s"}`;

/** `#7`, or `owner/name#7` for one of another repository. */
const ref = (repo: string | null, number: number | null, home: string) =>
  `${
    repo === null || repo.toLowerCase() === home.toLowerCase() ? "" : repo
  }#${number}`;

function closedLine(by: Closer, home: string): string {
  switch (by.kind) {
    case "pull-request":
      return `Closed by pull request ${ref(by.repo, by.number, home)}.`;
    case "commit": {
      const away = by.repo !== null &&
        by.repo.toLowerCase() !== home.toLowerCase();
      return `Closed by commit ${clean(by.sha ?? "").slice(0, 7)}${
        away ? ` in ${by.repo}` : ""
      }.`;
    }
    case "project":
      return "Closed by a project's automation.";
    case "hand":
      return "Closed by hand.";
    case "unreadable":
      return "What closed it could not be read.";
    case "not-told":
      return "GitHub does not say what closed it.";
  }
}

function linkedLine(p: Linked, s: IssueStatus): string {
  const start = `Linked pull request ${ref(p.repo, p.number, s.repo)}: `;
  if (p.state === "open") return `${start}open.`;
  if (p.state === "closed") return `${start}closed without merging.`;
  const again = s.state === "open" && s.reopenedAt && p.mergedAt &&
      s.reopenedAt > p.mergedAt
    ? `; the issue was reopened after that, ${s.reopenedAt.slice(0, 10)}`
    : "";
  return `${start}merged${p.into === null ? "" : ` into ${clean(p.into)}`}${
    on(p.mergedAt)
  }, ${commit(p.mergeCommit)}${again}.`;
}

/** The first line: the issue's state, and why it was closed. */
function stateLine(s: IssueStatus): string {
  const start = `Issue ${s.number} in ${s.repo}: `;
  if (s.state === "open") return `${start}open.`;
  const day = on(s.closedAt);
  switch (s.reason) {
    case "COMPLETED":
      return `${start}closed as completed${day}.`;
    case "NOT_PLANNED":
      return `${start}closed as not planned${day}.`;
    case "DUPLICATE":
      return `${start}closed as a duplicate${day}.`;
    case null:
      return `${start}closed${day}. GitHub gives no reason, so it counts as completed.`;
    default:
      return `${start}closed${day}, with the reason ${clean(s.reason)}.`;
  }
}

/** The verdict, the first that fits, and how it is said. */
function judge(s: IssueStatus): [StatusReport["verdict"], string] {
  const merged = s.linked.find((p) => p.state === "merged");
  if (s.state === "open") {
    if (merged) {
      return [
        "open with a merged fix",
        `open with a merged fix: pull request ${
          ref(merged.repo, merged.number, s.repo)
        }, ${commit(merged.mergeCommit)}.`,
      ];
    }
    return [
      "not done",
      s.linkedLeft > 0
        ? "not done, as far as can be told: not all its linked pull requests could be checked."
        : "not done.",
    ];
  }
  if (s.reason === "NOT_PLANNED" || s.reason === "DUPLICATE") {
    return ["closed without a fix", "closed without a fix."];
  }
  if (s.reason !== null && s.reason !== "COMPLETED") {
    return [null, "none, as that reason is not known here."];
  }
  const by = s.closedBy?.kind;
  if (
    merged || by === "pull-request" || by === "commit" || by === "unreadable"
  ) return ["done", "done."];
  return [
    "done",
    s.linkedLeft > 0
      ? "done, but not all its linked pull requests could be checked."
      : s.linked.length > 0
      ? "done, but no linked pull request is merged."
      : "done, but GitHub shows no commit or pull request for the fix.",
  ];
}

const EMPTY = {
  state: null,
  reason: null,
  closedAt: null,
  closedBy: null,
  linked: [],
  linkedLeft: 0,
  reopenedAt: null,
  mergeCommit: null,
  mergedAt: null,
  verdict: null,
};

/** The report on what was found under a number, with its answer as text. */
export function statusReport(s: Status): StatusReport {
  switch (s.kind) {
    case "no-such-number":
      return {
        ...EMPTY,
        ...s,
        text: `Issue ${s.number} was not found in ${s.repo}.`,
      };
    case "no-such-repo":
    case "unreadable":
      return {
        ...EMPTY,
        kind: s.kind,
        repo: s.why.repo,
        number: s.number,
        text: unavailable(s.why),
      };
    case "pull-request": {
      const state = s.state === "merged"
        ? `merged${on(s.mergedAt)}, ${commit(s.mergeCommit)}`
        : s.state === "closed"
        ? "closed without merging"
        : "open";
      return {
        ...EMPTY,
        ...s,
        text:
          `${s.number} in ${s.repo} is a pull request, not an issue: ${state}.`,
      };
    }
    case "issue": {
      const [verdict, words] = judge(s);
      const lines = [stateLine(s)];
      if (s.closedBy) lines.push(closedLine(s.closedBy, s.repo));
      for (const p of s.linked.slice(0, MAX_LISTED)) {
        lines.push(linkedLine(p, s));
      }
      const more = s.linked.length - MAX_LISTED;
      if (more > 0) {
        lines.push(
          `${more} more linked pull request${
            more === 1 ? " is" : "s are"
          } not listed.`,
        );
      }
      if (s.linkedLeft > 0) {
        lines.push(`${pulls(s.linkedLeft)} could not be read.`);
      }
      if (s.linked.length + s.linkedLeft === 0) lines.push(NONE_LINKED);
      lines.push(`Verdict: ${words}`);
      return {
        ...EMPTY,
        ...s,
        reason: s.reason && clean(s.reason),
        linked: s.linked.map((p) => ({ ...p, into: p.into && clean(p.into) })),
        verdict,
        text: lines.join("\n"),
      };
    }
  }
}
