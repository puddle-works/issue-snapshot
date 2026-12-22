/**
 * The shape of what a run answers and keeps.
 *
 * @module
 */
import { z } from "npm:zod@4";

/** A pull request that closes or mentions an issue. */
export const PullSchema = z.object({
  repo: z.string(),
  number: z.number().int(),
  state: z.enum(["open", "closed", "merged"]),
  mergedAt: z.string().nullable(),
  into: z.string().nullable().describe(
    "The branch it is for, when that isn't its repository's default one.",
  ),
});

/** One open issue. */
export const IssueSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  author: z.string().nullable().describe("Null when the account is gone."),
  createdAt: z.string(),
  updatedAt: z.string(),
  ageDays: z.number().int(),
  labels: z.array(z.string()),
  labelCount: z.number().int(),
  comments: z.number().int(),
  pullRequestsChecked: z.boolean().describe(
    "False when they could not be read: then the lists below say nothing.",
  ),
  closing: z.array(PullSchema),
  closingLeft: z.number().int().describe("Closing pull requests not read."),
  mentions: z.array(PullSchema).describe(
    "Pull requests that mention it and don't close it.",
  ),
  moreMentions: z.boolean().describe(
    "True when it has more references than were read.",
  ),
  reopenedAt: z.string().nullable(),
  probablyFixed: z.boolean().describe(
    "True when a closing pull request is merged.",
  ),
  commits: z.object({
    count: z.number().int().nullable().describe(
      "Commits on the default branch that name it; null when not checked.",
    ),
    atLeast: z.boolean().describe("True when older ones may not be counted."),
    latest: z.object({ sha: z.string(), date: z.string() }).nullable(),
  }),
});
/** One open issue. */
export type IssueReport = z.infer<typeof IssueSchema>;

const ChangedSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  both: z.boolean().describe("Opened and closed since the last snapshot."),
});

/** The report on one repository: the one item of a result. */
export const ReportSchema = z.object({
  repo: z.string().describe("The repository's current owner/name."),
  status: z.enum(["found", "not-found", "unreadable", "no-issues"]),
  total: z.number().int().nullable().describe("How many issues are open."),
  issues: z.array(IssueSchema).describe(
    "The oldest 100 of them, oldest first.",
  ),
  branch: z.string().nullable().describe("The default branch."),
  commitsReadBackTo: z.string().nullable().describe(
    "How far back commits were read, when that isn't to the oldest issue.",
  ),
  comparedFrom: z.string().nullable().describe(
    "From when on changes are told; null when there is nothing to compare with.",
  ),
  changes: z.object({
    opened: z.array(ChangedSchema),
    closed: z.array(ChangedSchema),
    reopened: z.array(ChangedSchema),
    partial: z.boolean().describe("True when there were more than were read."),
  }).nullable().describe("Null when not compared, or not readable."),
  text: z.string().describe("The answer as text."),
});
/** The report on one repository. */
export type Report = z.infer<typeof ReportSchema>;

/** What is kept of one run, for the next one to compare with. */
export const SnapshotSchema = z.object({
  repo: z.string(),
  since: z.iso.datetime().describe("From when on the next run tells changes."),
  carried: z.boolean().describe(
    "True when `since` is an earlier run's, whose changes were not read.",
  ),
  takenAt: z.iso.datetime(),
  total: z.number().int(),
  issues: z.array(IssueSchema),
});
/** What is kept of one run. */
export type Snapshot = z.infer<typeof SnapshotSchema>;

const VERDICTS = [
  "done",
  "closed without a fix",
  "open with a merged fix",
  "not done",
] as const;

/** Whether one issue is done: the one item of a status. */
export const StatusReportSchema = z.object({
  repo: z.string(),
  number: z.number().int(),
  kind: z.enum([
    "issue",
    "pull-request",
    "no-such-number",
    "no-such-repo",
    "unreadable",
  ]).describe("What the number turned out to be."),
  state: z.enum(["open", "closed", "merged"]).nullable(),
  reason: z.string().nullable().describe(
    "GitHub's reason for closing it; null when open or not given.",
  ),
  closedAt: z.string().nullable(),
  closedBy: z.object({
    kind: z.enum([
      "pull-request",
      "commit",
      "project",
      "hand",
      "not-told",
      "unreadable",
    ]),
    repo: z.string().nullable(),
    number: z.number().int().nullable(),
    sha: z.string().nullable(),
  }).nullable().describe("What closed the issue; null when it is open."),
  linked: z.array(PullSchema.extend({ mergeCommit: z.string().nullable() }))
    .describe("The pull requests linked to the issue as closing it."),
  linkedLeft: z.number().int().describe(
    "Linked pull requests that could not be read.",
  ),
  reopenedAt: z.string().nullable(),
  mergeCommit: z.string().nullable().describe("Of a merged pull request."),
  mergedAt: z.string().nullable().describe("Of a merged pull request."),
  verdict: z.enum(VERDICTS).nullable().describe(
    "Null for anything but an issue, or a close reason that is not known.",
  ),
  text: z.string().describe("The answer as text."),
});
/** Whether one issue is done. */
export type StatusReport = z.infer<typeof StatusReportSchema>;
