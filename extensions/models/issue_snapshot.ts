/**
 * @puddleworks/issue-snapshot — GitHub issue snapshot and fix status
 *
 * For one GitHub repository, list its open issues with the pull requests and
 * default-branch commits that name them, flag the ones a merged closing pull
 * request has probably fixed, and tell what was opened and closed since the
 * previous snapshot. It reads GitHub with gh, changes nothing there and calls
 * no model; each run is kept in swamp data as the one the next compares with.
 *
 * Out of scope:
 * - Filing, closing, labelling or commenting on issues (#85)
 * - Several repositories in one run, or a whole owner (#100)
 * - Ranking issues by importance
 *
 * First drafted by puddleworks-factory from the app spec `issue-snapshot`.
 *
 * @module
 */
import { z } from "npm:zod@4";
import { answer, type Compared, unavailable } from "./_lib/answer.ts";
import { Asker } from "./_lib/ask.ts";
import { type Changes, readChanges } from "./_lib/changes.ts";
import { type Gh, realGh } from "./_lib/cli.ts";
import { type History, readHistory } from "./_lib/commits.ts";
import {
  type Details,
  type Listing,
  type NotRead,
  parseRepo,
  readDetails,
  readList,
} from "./_lib/read.ts";
import {
  type IssueReport,
  type Report,
  ReportSchema,
  type Snapshot,
  SnapshotSchema,
} from "./_lib/schema.ts";
import { clean } from "./_lib/text.ts";

/** Settings fixed once per model instance by the builder, not the person running it. */
export const GlobalArgsSchema = z.object({});
/** The settings, as the run method receives them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/** Arguments for `run` — one per specification input. */
export const RunArgsSchema = z.object({
  repo: z.string().min(1).describe(
    "The GitHub repository to read, as owner/name, such as octocat/hello-world.",
  ),
});
/** The inputs of one run. */
export type RunArgs = z.infer<typeof RunArgsSchema>;

/** One run's result: the report on the repository, as its one item. */
export const ResultSchema = z.object({
  args: RunArgsSchema,
  items: z.array(ReportSchema).describe(
    "The report, as one item; none when no issue is open and there is nothing else to say.",
  ),
  ranAt: z.iso.datetime(),
});
/** One run's result, as written to the result resource. */
export type Result = z.infer<typeof ResultSchema>;

/** Everything read about a repository in one run. */
export interface Read {
  /** Null for an issue whose pull requests could not be read. */
  details: Array<Details | null>;
  /** Null when the commits could not be read. */
  history: History | null;
  /** Null when there was nothing to compare with, or it could not be read. */
  changes: Changes | null;
}
/** A repository's open issues, and how to read the rest. */
export interface Found {
  list: Listing;
  /** Reads the rest; `from` is when the previous snapshot was, or null. */
  finish: (from: string | null) => Promise<Read>;
}

/** Reads one repository with the given gh and clock. It changes nothing. */
export async function runWith(
  args: RunArgs,
  gh: Gh,
  now: () => number = Date.now,
): Promise<Array<Found | NotRead>> {
  const [owner, name] = parseRepo(args.repo);
  const asker = new Asker(gh, now);
  const list = await readList(asker, owner, name);
  if (list.status !== "found") return [list];
  const finish = async (from: string | null): Promise<Read> => {
    const [details, history, changes] = await Promise.all([
      readDetails(asker, list.issues),
      readHistory(asker, list),
      from === null ? null : readChanges(asker, list.repo, from, list.since),
    ]);
    return { details, history, changes };
  };
  return [{ list, finish }];
}

/**
 * Reads one repository's open issues from GitHub, and gives back how to read
 * the rest, which depends on the snapshot before. Changes nothing on GitHub.
 */
export function run(
  args: RunArgs,
  _settings: GlobalArgs,
): Promise<Array<Found | NotRead>> {
  return runWith(args, realGh);
}

/** What the run method calls. Tests swap `run` here to check the wiring without the real behaviour. */
export const behaviour = { run };

const DAY_MS = 86_400_000;
/** The day a date is on, counted in days. */
const dayNumber = (date: string) => Math.floor(Date.parse(date) / DAY_MS);

/** The issues as they are reported and kept, with text made safe to show. */
function issueReports(list: Listing, read: Read): IssueReport[] {
  return list.issues.map((i, n) => {
    const d = read.details[n];
    const named = read.history?.named.get(i.number);
    const pulls = (all: Details["closing"]) =>
      all.map((p) => ({ ...p, into: p.into === null ? null : clean(p.into) }));
    return {
      number: i.number,
      title: clean(i.title, 200),
      author: i.author === null ? null : clean(i.author),
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
      ageDays: Math.max(0, dayNumber(list.now) - dayNumber(i.createdAt)),
      labels: i.labels.map((l) => clean(l)),
      labelCount: i.labelCount,
      comments: i.comments,
      pullRequestsChecked: d !== null,
      closing: pulls(d?.closing ?? []),
      closingLeft: d?.closingLeft ?? 0,
      mentions: pulls(d?.mentions ?? []),
      moreMentions: d?.moreMentions ?? false,
      reopenedAt: d?.reopenedAt ?? null,
      probablyFixed: d?.closing.some((p) => p.state === "merged") ?? false,
      commits: named ?? { count: null, atLeast: false, latest: null },
    };
  });
}

/** The report on a repository that was read, and what to keep of it. */
function report(
  list: Listing,
  read: Read,
  before: Snapshot | "unreadable" | null,
): { item: Report | null; snapshot: Snapshot } {
  const previous = before === "unreadable" ? null : before;
  const compared: Compared = before === null
    ? { with: "nothing" }
    : before === "unreadable"
    ? { with: "unreadable" }
    : { with: "snapshot", carried: before.carried };
  const issues = issueReports(list, read);
  const safe = (all: Changes["opened"]) =>
    all.map((c) => ({ ...c, title: clean(c.title, 200) }));
  const r = {
    repo: list.repo,
    status: list.status,
    total: list.total,
    issues,
    branch: list.head && clean(list.head.branch),
    commitsReadBackTo: read.history?.readBackTo ?? null,
    comparedFrom: previous?.since ?? null,
    changes: read.changes && {
      opened: safe(read.changes.opened),
      closed: safe(read.changes.closed),
      reopened: safe(read.changes.reopened),
      partial: read.changes.partial,
    },
  };
  const text = answer(r, compared);
  // Changes that could not be read are left to the next run, which then starts
  // where this one did.
  const carried = previous !== null && read.changes === null;
  return {
    item: text === null ? null : { ...r, text },
    snapshot: {
      repo: list.repo,
      since: carried ? previous.since : list.since,
      carried,
      takenAt: list.now,
      total: list.total,
      issues,
    },
  };
}

/** The report on a repository whose issues can't be read. */
const notRead = (n: NotRead): Report => ({
  repo: n.repo,
  status: n.status,
  total: null,
  issues: [],
  branch: null,
  commitsReadBackTo: null,
  comparedFrom: null,
  changes: null,
  text: unavailable(n),
});

interface MethodContext {
  globalArgs: GlobalArgs;
  logger?: {
    info: (message: string, values: Record<string, unknown>) => void;
  };
  writeResource: (
    specName: string,
    name: string,
    data: Record<string, unknown>,
  ) => Promise<{ name: string }>;
  // swamp always gives these; the generated test, which stubs `run`, does not.
  modelType?: unknown;
  modelId?: string;
  createFileWriter?: (
    specName: string,
    name: string,
  ) => { writeText: (text: string) => Promise<{ name: string }> };
  dataRepository?: {
    getContent: (
      type: unknown,
      modelId: string,
      name: string,
    ) => Promise<Uint8Array | null>;
  };
}

/** Reads and writes the kept snapshot of one repository, by GitHub's number for it. */
function kept(context: MethodContext, id: number) {
  const { createFileWriter, dataRepository, modelType, modelId } = context;
  if (!createFileWriter || !dataRepository || modelId === undefined) {
    throw new Error("swamp gave this run no way to read or keep snapshots");
  }
  const name = `snapshot-${id}`;
  return {
    // Read as bytes: readResource would resolve a title that looks like a
    // vault reference.
    read: async (): Promise<Snapshot | "unreadable" | null> => {
      const bytes = await dataRepository.getContent(modelType, modelId, name);
      if (bytes === null) return null;
      try {
        return SnapshotSchema.parse(
          JSON.parse(new TextDecoder().decode(bytes)),
        );
      } catch {
        return "unreadable";
      }
    },
    write: (snapshot: Snapshot) =>
      createFileWriter("snapshot", name).writeText(JSON.stringify(snapshot)),
  };
}

/** The `@puddleworks/issue-snapshot` model: one `run` method that writes one result and keeps the snapshot. */
export const model = {
  type: "@puddleworks/issue-snapshot",
  version: "2026.12.22.1",
  globalArguments: GlobalArgsSchema,
  resources: {
    result: {
      description:
        "The report on one repository, as one item: its open issues, oldest first and at most 100, with the pull requests and default-branch commits that name them, and what was opened and closed since the previous snapshot. `text` is the whole answer. No item when no issue is open and nothing changed.",
      schema: ResultSchema,
      lifetime: "infinite" as const,
      garbageCollection: 20,
    },
  },
  files: {
    snapshot: {
      description:
        "The open issues one run saw in one repository, as JSON, and from when on the next run tells changes. Named by GitHub's number for the repository.",
      contentType: "application/json",
      lifetime: "infinite" as const,
      garbageCollection: 100,
    },
  },
  methods: {
    run: {
      description:
        "For one GitHub repository, record its open issues with the pull requests and default-branch commits that name them as a snapshot, flag the ones a merged closing pull request has probably fixed, and answer what was opened and closed since the previous snapshot, read-only and without calling a model.",
      arguments: RunArgsSchema,
      execute: async (args: RunArgs, context: MethodContext) => {
        context.logger?.info("Reading {repo}", { repo: clean(args.repo) });
        const seen = await behaviour.run(args, context.globalArgs);
        const items: Report[] = [];
        const keep: Array<() => Promise<{ name: string }>> = [];
        for (const one of seen) {
          if ("status" in one) {
            items.push(notRead(one));
            continue;
          }
          const store = kept(context, one.list.id);
          const before = await store.read();
          const from = before === null || before === "unreadable"
            ? null
            : before.since;
          const { item, snapshot } = report(
            one.list,
            await one.finish(from),
            before,
          );
          if (item) items.push(item);
          keep.push(() => store.write(snapshot));
        }
        const result: Result = { args, items, ranAt: new Date().toISOString() };
        // The answer first: if it can't be written, what changed stays new.
        const dataHandles = [
          await context.writeResource("result", "result", result),
        ];
        for (const write of keep) dataHandles.push(await write());
        return { dataHandles };
      },
    },
  },
};
