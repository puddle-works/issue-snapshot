/**
 * Asks GitHub through gh, within one time limit for the whole run. It only
 * reads: GraphQL queries, and GETs.
 *
 * @module
 */
import type { Gh, GhResult } from "./cli.ts";
import { clean } from "./text.ts";

/** The time limit of one run's gh calls together. */
export const LIMIT_MS = 7_000;

/** One error in a GraphQL answer. */
export interface AskError {
  type?: string;
  message?: string;
  path?: Array<string | number>;
}
/** A GraphQL answer, which can have both data and errors. */
export interface Answer<T> {
  data: T | null;
  errors: AskError[];
  /** When GitHub answered, by its own clock, if the headers were asked for. */
  date: number | null;
  /** What gh or GitHub said went wrong; empty when nothing did. */
  problem: string;
}

/** Calls gh within what is left of the run's time. */
export class Asker {
  readonly #gh: Gh;
  readonly #now: () => number;
  readonly #start: number;

  constructor(gh: Gh, now: () => number) {
    this.#gh = gh;
    this.#now = now;
    this.#start = now();
  }

  /** How long ago the run started, in ms. */
  elapsed(): number {
    return this.#now() - this.#start;
  }

  async #call(args: string[]): Promise<GhResult> {
    const late = () =>
      new Error(
        `GitHub did not answer within ${LIMIT_MS / 1000} seconds. Try again.`,
      );
    const left = LIMIT_MS - this.elapsed();
    if (left <= 0) throw late();
    const r = await this.#gh(
      ["api", "--hostname", "github.com", ...args],
      left,
    );
    if (r.timedOut) throw late();
    return r;
  }

  /** Runs one GraphQL query; with `dated`, also reads GitHub's clock. */
  async query<T>(
    text: string,
    vars: Record<string, string> = {},
    dated = false,
  ): Promise<Answer<T>> {
    const r = await this.#call([
      "graphql",
      ...(dated ? ["-i"] : []),
      "-f",
      `query=${text}`,
      // -f, not -F: the values stay strings whatever they look like.
      ...Object.entries(vars).flatMap(([k, v]) => ["-f", `${k}=${v}`]),
    ]);
    let body = r.stdout;
    let date: number | null = null;
    if (dated) {
      const end = body.match(/\r?\n\r?\n/);
      if (end) {
        const header = body.slice(0, end.index).match(/^date:\s*(.+?)\s*$/im);
        const at = header ? Date.parse(header[1]) : NaN;
        date = Number.isNaN(at) ? null : at;
        body = body.slice(end.index! + end[0].length);
      }
    }
    let answer: { data?: T | null; errors?: AskError[] } | null = null;
    try {
      answer = JSON.parse(body);
    } catch {
      // Not JSON: what gh said is the problem, below.
    }
    const errors = Array.isArray(answer?.errors) ? answer.errors : [];
    const messages = clean(
      errors.map((e) => e.message ?? e.type ?? "").filter(Boolean).join("; "),
      300,
    );
    const problem = messages ||
      (r.code === 0 && answer?.data
        ? ""
        : clean(r.stderr, 300) || "the answer was not what GitHub should give");
    return { data: answer?.data ?? null, errors, date, problem };
  }

  /** Reads one page of a REST list, through a jq filter. */
  async get<T>(path: string, filter: string): Promise<T> {
    const r = await this.#call([path, "-q", filter]);
    if (r.code !== 0) {
      throw new Error(clean(r.stderr, 300) || `gh stopped with ${r.code}`);
    }
    return JSON.parse(r.stdout) as T;
  }
}
