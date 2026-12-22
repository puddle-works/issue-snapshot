/**
 * Writes the answer as text.
 *
 * @module
 */
import { MAX_COMMITS } from "./commits.ts";
import type { NotRead, Pull } from "./read.ts";
import type { IssueReport, Report } from "./schema.ts";

/** The most changes of each kind, and pull requests of one issue, written out. */
export const MAX_LISTED = 20;

const day = (date: string) => date.slice(0, 10);
const minute = (date: string) => `${date.slice(0, 16).replace("T", " ")} UTC`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** `items` joined, with how many were left out: by the limit, or unread. */
function listed(items: string[], join: string, unread = 0): string {
  const left = Math.max(0, items.length - MAX_LISTED) + unread;
  const shown = items.slice(0, MAX_LISTED).join(join);
  return left > 0
    ? `${shown}${join === "; " ? ";" : ""} and ${left} more`
    : shown;
}

/** What to say of a repository whose issues can't be read. */
export function unavailable({ repo, status, reason }: NotRead): string {
  switch (status) {
    case "not-found":
      return `${repo} does not exist on GitHub, or gh's sign-in can't see it.`;
    case "unreadable":
      return `${repo} can't be read with gh's sign-in. GitHub says: ${reason}`;
    case "no-issues":
      return `${repo} has issues turned off.`;
  }
}

/** The lines on one issue. */
function issueLines(i: IssueReport, repo: string, branch: string): string[] {
  const name = (p: Pull) =>
    `${p.repo.toLowerCase() === repo.toLowerCase() ? "" : p.repo}#${p.number}`;
  const withState = (p: Pull) => `${name(p)} (${p.state})`;
  const lines = [
    `#${i.number} ${i.title}`,
    "  " + [
      i.ageDays === 0 ? "opened today" : `${plural(i.ageDays, "day")} old`,
      listed(i.labels, ", ", i.labelCount - i.labels.length) || "no labels",
      plural(i.comments, "comment"),
      `by ${i.author ?? "ghost"}`,
      `updated ${day(i.updatedAt)}`,
    ].join("; "),
  ];
  if (!i.pullRequestsChecked) {
    lines.push(
      "  Pull requests not checked: GitHub gave no full answer in time",
    );
  }
  for (const p of i.closing.filter((p) => p.state === "merged")) {
    const merged = p.mergedAt ?? "";
    lines.push(
      `  Probably fixed: closing pull request ${name(p)} was merged${
        p.into === null ? "" : ` into ${p.into}`
      } ${day(merged)}${
        i.reopenedAt && i.reopenedAt > merged
          ? `; the issue was reopened after that, ${day(i.reopenedAt)}`
          : ""
      }`,
    );
  }
  const unmerged = i.closing.filter((p) => p.state !== "merged");
  if (unmerged.length > 0) {
    lines.push(
      `  Closing pull requests not merged: ${
        listed(unmerged.map(withState), ", ", i.closingLeft)
      }`,
    );
  } else if (i.closingLeft > 0) {
    lines.push(`  ${i.closingLeft} more closing pull requests not read`);
  }
  if (i.closingLeft > 0 && !i.probablyFixed) {
    lines.push(
      `  Only the first ${i.closing.length} closing pull requests were checked for a merge`,
    );
  }
  const n = i.mentions.length;
  if (n > 0) {
    const what = i.moreMentions
      ? `at least ${plural(n, "pull request")}:`
      : n === 1
      ? "pull request"
      : "pull requests";
    lines.push(
      `  Mentioned by ${what} ${listed(i.mentions.map(withState), ", ")}`,
    );
  } else if (i.moreMentions) {
    lines.push("  No other pull request among its latest 50 references");
  }
  const { count, atLeast, latest } = i.commits;
  if (count && latest) {
    lines.push(
      `  Named by ${atLeast ? "at least " : ""}${
        plural(count, "commit")
      } on ${branch}, ${count > 1 || atLeast ? "the latest " : ""}${
        latest.sha.slice(0, 7)
      } from ${day(latest.date)}`,
    );
  }
  return lines;
}

/** How the comparison with the previous run stands. */
export type Compared =
  | { with: "nothing" }
  | { with: "unreadable" }
  | { with: "snapshot"; carried: boolean };

/** The lines on what changed since the previous run. */
function changeLines(r: Omit<Report, "text">, compared: Compared): string[] {
  if (compared.with === "nothing") {
    return ["There is no earlier snapshot to compare with."];
  }
  if (compared.with === "unreadable") {
    return [
      "The earlier snapshot could not be read, so there is nothing to compare with.",
    ];
  }
  const from = minute(r.comparedFrom!);
  const why = "as the last run could not read the changes";
  const last = `the last snapshot (${from})`;
  if (r.changes === null) {
    return [
      `What was opened or closed since ${
        compared.carried ? from : last
      } could not be read; the next run looks again.`,
    ];
  }
  const { opened, closed, reopened, partial } = r.changes;
  if (opened.length + closed.length + reopened.length === 0 && !partial) {
    return [
      `Nothing opened or closed since ${
        compared.carried ? `${from}, ${why}` : last
      }.`,
    ];
  }
  const least = partial ? "at least " : "";
  const lines = [
    `Since ${
      compared.carried ? `${from}, ${why}` : last
    }: ${least}${opened.length} opened, ${least}${closed.length} closed${
      reopened.length > 0 ? `, ${least}${reopened.length} reopened` : ""
    }.`,
  ];
  if (partial) {
    lines.push(
      "Not all issues updated since then could be read, so there may be more.",
    );
  }
  for (
    const [title, list, also] of [
      ["Opened", opened, " (closed since)"],
      ["Closed", closed, " (opened since)"],
      ["Reopened", reopened, ""],
    ] as const
  ) {
    if (list.length === 0) continue;
    lines.push(
      `${title}: ${
        listed(
          list.map((c) => `#${c.number} ${c.title}${c.both ? also : ""}`),
          "; ",
        )
      }`,
    );
  }
  return lines;
}

/**
 * The answer for a repository that was read, or null when there is nothing to
 * say but that no issue is open.
 */
export function answer(
  r: Omit<Report, "text">,
  compared: Compared,
): string | null {
  const total = r.total ?? 0;
  const changes = changeLines(r, compared);
  if (total === 0) {
    const quiet = compared.with === "nothing" ||
      (r.changes !== null && !r.changes.partial &&
        r.changes.opened.length + r.changes.closed.length +
              r.changes.reopened.length === 0);
    return quiet ? null : ["No open issues.", ...changes].join("\n");
  }
  const left = total - r.issues.length;
  const fixed = r.issues.filter((i) => i.probablyFixed).length;
  const branch = r.branch ?? "";
  const lines = [
    `${r.repo}: ${plural(total, "open issue")}${
      left > 0
        ? `; these are the ${r.issues.length} oldest, ${left} more ${
          left === 1 ? "is" : "are"
        } not listed`
        : total > 1
        ? ", oldest first"
        : ""
    }.${
      fixed > 0
        ? ` ${fixed}${left > 0 ? " of these" : ""} ${
          fixed === 1 ? "looks" : "look"
        } already fixed.`
        : ""
    }`,
    ...changes,
  ];
  if (r.commitsReadBackTo !== null) {
    lines.push(
      `Only the newest ${MAX_COMMITS} commits on ${branch} were read, back to ${
        day(r.commitsReadBackTo)
      }; older ones naming an issue are not counted.`,
    );
  } else if (r.issues.some((i) => i.commits.count === null)) {
    lines.push(
      `The commits on ${branch} could not be read, so which issues they name was not checked.`,
    );
  }
  for (const i of r.issues) lines.push(...issueLines(i, r.repo, branch));
  return lines.join("\n");
}
