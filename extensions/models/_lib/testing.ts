/**
 * A made-up GitHub for the tests: issues, pull requests and commits that
 * change over time, answered through a fake gh, and an in-memory swamp store.
 *
 * @module
 */
import type { Gh, GhResult } from "./cli.ts";
import { model, runWith } from "../issue_snapshot.ts";
import { behaviour, type Result } from "../issue_snapshot.ts";

/** A made-up pull request. */
export interface FakePull {
  number: number;
  state: "OPEN" | "CLOSED" | "MERGED";
  mergedAt?: string;
  base?: string;
  repo?: string;
  repoDefault?: string;
}
/** A made-up issue. */
export interface FakeIssue {
  number: number;
  title?: string;
  createdAt: string;
  updatedAt?: string;
  closedAt?: string | null;
  reopenedAt?: string;
  author?: string | null;
  labels?: string[];
  comments?: number;
  closing?: FakePull[];
  /** Pull requests that mention it; "issue" is a mention by an issue. */
  mentions?: Array<FakePull | "issue">;
  /** More references than the ones that are read. */
  moreMentions?: boolean;
}
/** A made-up commit on the default branch, newest first in the list. */
export interface FakeCommit {
  sha: string;
  message: string;
  date: string;
}
/** Which call to change the answer of. */
export type Op = "List" | "Details" | "OpenSince" | "ClosedSince" | "commits";

/** The made-up GitHub. */
export class World {
  id = 4242;
  repo = "example/widgets";
  branch: string | null = "main";
  issuesOn = true;
  issues: FakeIssue[] = [];
  commits: FakeCommit[] = [];
  /** GitHub's clock. */
  time = "2026-12-22T12:00:00Z";
  /** How far this computer's clock is ahead of GitHub's, in ms. */
  skew = 0;
  /** How long the first call takes, in ms. */
  firstCall = 0;
  /** Called after the first call was answered: what happens during a run. */
  during: (() => void) | null = null;
  /** Replaces the answer of a call; null leaves it. `nth` counts from 0. */
  answer: (op: Op, nth: number, limit: number) => Partial<GhResult> | null =
    () => null;
  /** Every call's arguments. */
  calls: string[][] = [];
  #counts = new Map<Op, number>();
  #passed = 0;

  /** This computer's clock. */
  now = () => Date.parse(this.time) + this.skew + this.#passed;

  #pull(p: FakePull) {
    const repo = p.repo ?? this.repo;
    return {
      number: p.number,
      state: p.state,
      mergedAt: p.mergedAt ?? null,
      baseRefName: p.base ?? "main",
      repository: {
        nameWithOwner: repo,
        defaultBranchRef: { name: p.repoDefault ?? "main" },
      },
    };
  }
  #reopened(i: FakeIssue) {
    return { nodes: i.reopenedAt ? [{ createdAt: i.reopenedAt }] : [] };
  }
  /** The last time anything happened to an issue. */
  #updated(i: FakeIssue) {
    return i.updatedAt ??
      [i.createdAt, i.closedAt ?? "", i.reopenedAt ?? ""].sort().at(-1)!;
  }
  #open() {
    return this.issues.filter((i) => !i.closedAt).sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : 1
    );
  }

  #data(op: Op, vars: Record<string, string>, query: string): unknown {
    if (op === "List") {
      const open = this.#open();
      return {
        repository: {
          databaseId: this.id,
          nameWithOwner: this.repo,
          hasIssuesEnabled: this.issuesOn,
          defaultBranchRef: this.branch === null
            ? null
            : { name: this.branch, target: { oid: "f".repeat(40) } },
          issues: {
            totalCount: open.length,
            nodes: open.slice(0, 100).map((i) => ({
              id: `I_${i.number}`,
              number: i.number,
              title: i.title ?? `Issue ${i.number}`,
              createdAt: i.createdAt,
              updatedAt: this.#updated(i),
              author: i.author === null ? null : { login: i.author ?? "alex" },
              labels: {
                totalCount: i.labels?.length ?? 0,
                nodes: (i.labels ?? []).slice(0, 20).map((name) => ({ name })),
              },
              comments: { totalCount: i.comments ?? 0 },
            })),
          },
        },
      };
    }
    if (op === "Details") {
      const ids = [...query.matchAll(/"I_(\d+)"/g)].map((m) => Number(m[1]));
      return {
        nodes: ids.map((n) => {
          const i = this.issues.find((i) => i.number === n)!;
          return {
            closing: {
              totalCount: i.closing?.length ?? 0,
              nodes: (i.closing ?? []).slice(0, 20).map((p) => this.#pull(p)),
            },
            mentions: {
              pageInfo: { hasPreviousPage: i.moreMentions ?? false },
              nodes: (i.mentions ?? []).map((m) => ({
                source: m === "issue" ? {} : this.#pull(m),
              })),
            },
            reopened: this.#reopened(i),
          };
        }),
      };
    }
    const closed = op === "ClosedSince";
    const all = this.issues.filter((i) =>
      !!i.closedAt === closed && this.#updated(i) >= vars.since
    ).sort((a, b) => this.#updated(a) < this.#updated(b) ? -1 : 1);
    const start = Number(vars.after ?? 0);
    return {
      repository: {
        issues: {
          pageInfo: {
            hasNextPage: all.length > start + 100,
            endCursor: String(start + 100),
          },
          nodes: all.slice(start, start + 100).map((i) => ({
            number: i.number,
            title: i.title ?? `Issue ${i.number}`,
            state: closed ? "CLOSED" : "OPEN",
            createdAt: i.createdAt,
            closedAt: i.closedAt ?? null,
            reopened: this.#reopened(i),
          })),
        },
      },
    };
  }

  /** The fake gh. */
  gh: Gh = (args, limit) => {
    this.calls.push(args);
    const vars: Record<string, string> = {};
    args.forEach((a, i) => {
      if (args[i - 1] !== "-f") return;
      const at = a.indexOf("=");
      vars[a.slice(0, at)] = a.slice(at + 1);
    });
    const url = args.find((a) => a.startsWith("repos/"));
    const op = (url ? "commits" : vars.query.match(/^query (\w+)/)![1]) as Op;
    const nth = this.#counts.get(op) ?? 0;
    this.#counts.set(op, nth + 1);
    const ok = (stdout: string): GhResult => ({
      code: 0,
      stdout,
      stderr: "",
      timedOut: false,
    });
    const changed = this.answer(op, nth, limit);
    let result: GhResult;
    if (changed) {
      result = { ...ok(""), ...changed };
    } else if (url) {
      const q = new URL(`https://api.example/${url}`).searchParams;
      const page = Number(q.get("page"));
      result = ok(JSON.stringify(
        this.commits.filter((c) => c.date >= q.get("since")!)
          .slice((page - 1) * 100, page * 100),
      ));
    } else {
      result = ok(JSON.stringify({ data: this.#data(op, vars, vars.query) }));
    }
    if (op === "List") {
      this.#passed += this.firstCall;
      const date = new Date(Date.parse(this.time) + this.firstCall);
      result.stdout = `HTTP/2.0 200 OK\r\nDate: ${date.toUTCString()}\r\n` +
        `X-Other: a: b\r\n\r\n${result.stdout}`;
      this.during?.();
    }
    return Promise.resolve(result);
  };

  /** Starts counting calls again, for the next run at `time`. */
  at(time: string) {
    this.time = time;
    this.#counts.clear();
    this.#passed = 0;
    this.calls = [];
  }
}

/** swamp's store, in memory. */
export class Store {
  files = new Map<string, string[]>();
  results: Result[] = [];
  /** The order things were written in. */
  order: string[] = [];
  failResult = false;

  /** The snapshots kept under GitHub's number for a repository. */
  kept(id = 4242): Array<Record<string, unknown>> {
    return (this.files.get(`snapshot-${id}`) ?? []).map((t) => JSON.parse(t));
  }

  /** Runs the method, as swamp does, against a made-up GitHub. */
  async run(world: World, repo = "example/widgets"): Promise<Result> {
    const real = behaviour.run;
    behaviour.run = (args) => runWith(args, world.gh, world.now);
    try {
      await model.methods.run.execute({ repo }, {
        globalArgs: {},
        modelType: "type",
        modelId: "id",
        writeResource: (_spec, name, data) => {
          if (this.failResult) return Promise.reject(new Error("disk full"));
          this.order.push(name);
          this.results.push(data as Result);
          return Promise.resolve({ name });
        },
        createFileWriter: (_spec, name) => ({
          writeText: (text) => {
            this.order.push(name);
            this.files.set(name, [...(this.files.get(name) ?? []), text]);
            return Promise.resolve({ name });
          },
        }),
        dataRepository: {
          getContent: (_type, _id, name) => {
            const last = this.files.get(name)?.at(-1);
            return Promise.resolve(
              last === undefined ? null : new TextEncoder().encode(last),
            );
          },
        },
      });
    } finally {
      behaviour.run = real;
    }
    return this.results.at(-1)!;
  }

  /** Runs it and gives the answer, as the recipe shows it. */
  async text(world: World, repo?: string): Promise<string> {
    const { items } = await this.run(world, repo);
    return items.length === 0 ? "No open issues." : items[0].text;
  }
}
