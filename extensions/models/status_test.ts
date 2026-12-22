/**
 * Tests of the `status` method: whether one issue is done, against a made-up
 * GitHub that answers in the shapes the real one was seen to give.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertMatch,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import { parse } from "jsr:@std/yaml@1.0.10";
import type { Gh, GhResult } from "./_lib/cli.ts";
import { Store, World } from "./_lib/testing.ts";
import {
  behaviour,
  model,
  StatusArgsSchema,
  StatusResultSchema,
  statusWith,
} from "./issue_snapshot.ts";

const REPO = "example/widgets";
const NONE = "No pull request is linked to this issue.";
const sha = (c: string) => c.repeat(40);

type Json = Record<string, unknown>;

/** A linked pull request, as GitHub gives it. */
const pr = (number: number, state: string, more: Json = {}): Json => ({
  number,
  state,
  mergedAt: state === "MERGED" ? "2026-10-29T12:00:56Z" : null,
  baseRefName: "main",
  mergeCommit: state === "MERGED" ? { oid: sha("8") } : null,
  repository: { nameWithOwner: REPO, defaultBranchRef: { name: "main" } },
  ...more,
});
const byPull = (number: number, repo = REPO) => ({
  __typename: "PullRequest",
  number,
  repository: { nameWithOwner: repo },
});
const byCommit = (oid: string, repo = REPO) => ({
  __typename: "Commit",
  oid,
  repository: { nameWithOwner: repo },
});

/** An issue closed as completed by hand, with nothing linked. */
const issue = (
  { linked = [], total, closer = null, events, reopenedAt, ...more }: Json & {
    linked?: Array<Json | null>;
    total?: number;
    closer?: unknown;
    events?: unknown[];
    reopenedAt?: string;
  } = {},
): Json => ({
  __typename: "Issue",
  number: 44,
  state: "CLOSED",
  stateReason: "COMPLETED",
  closedAt: "2026-10-29T12:00:57Z",
  repository: { nameWithOwner: REPO },
  linked: { totalCount: total ?? linked.length, nodes: linked },
  closed: { nodes: events ?? [{ closer }] },
  reopened: { nodes: reopenedAt ? [{ createdAt: reopenedAt }] : [] },
  ...more,
});
const OPEN = { state: "OPEN", stateReason: null, closedAt: null, events: [] };

/** A gh that gives this answer to every call, and what it was asked. */
function answering(result: Partial<GhResult>) {
  const calls: string[][] = [];
  const gh: Gh = (args) => {
    calls.push(args);
    return Promise.resolve({
      code: 0,
      stdout: "",
      stderr: "",
      timedOut: false,
      ...result,
    });
  };
  return { gh, calls };
}
const found = (node: unknown, errors?: Json[]) =>
  answering({
    code: errors ? 1 : 0,
    stdout: JSON.stringify({
      data: { repository: { nameWithOwner: REPO, issueOrPullRequest: node } },
      ...(errors ? { errors } : {}),
    }),
  });

/** Runs the method as swamp does, and gives its record. */
async function status(gh: Gh, number = 44, repo = REPO) {
  const real = behaviour.status;
  const writes: Array<[string, string, Json]> = [];
  behaviour.status = (args) => statusWith(args, gh);
  try {
    await model.methods.status.execute({ repo, number }, {
      globalArgs: {},
      writeResource: (spec, name, data) => {
        writes.push([spec, name, data]);
        return Promise.resolve({ name });
      },
      createFileWriter: () => {
        throw new Error("status must keep no snapshot");
      },
    });
  } finally {
    behaviour.status = real;
  }
  assertEquals(writes.length, 1);
  assertEquals(writes[0].slice(0, 2), ["status", "status"]);
  const result = StatusResultSchema.parse(writes[0][2]);
  assertEquals(result.items.length, 1);
  return result.items[0];
}
const text = async (node: unknown, errors?: Json[]) =>
  (await status(found(node, errors).gh)).text;
const verdict = async (node: unknown, errors?: Json[]) =>
  (await text(node, errors)).split("\n").at(-1);

Deno.test("AC1: closed as completed by a pull request", async () => {
  const item = await status(
    found(issue({ closer: byPull(48), linked: [pr(48, "MERGED")] })).gh,
  );
  assertEquals(
    item.text,
    [
      "Issue 44 in example/widgets: closed as completed on 2026-10-29.",
      "Closed by pull request #48.",
      "Linked pull request #48: merged on 2026-10-29, merge commit 8888888.",
      "Verdict: done.",
    ].join("\n"),
  );
  assertEquals(item.verdict, "done");
  assertEquals(item.linked[0].mergeCommit, sha("8"));
});

Deno.test("AC2: closed by a commit, with a merged linked pull request", async () => {
  const item = await status(
    found(issue({ closer: byCommit(sha("a")), linked: [pr(103, "MERGED")] }))
      .gh,
  );
  assertEquals(
    item.text,
    [
      "Issue 44 in example/widgets: closed as completed on 2026-10-29.",
      "Closed by commit aaaaaaa.",
      "Linked pull request #103: merged on 2026-10-29, merge commit 8888888.",
      "Verdict: done.",
    ].join("\n"),
  );
  assertEquals(item.closedBy?.sha, sha("a"));
});

Deno.test("AC3: not planned and duplicate are never done, whatever is merged", async () => {
  for (
    const [stateReason, words] of [
      ["NOT_PLANNED", "closed as not planned"],
      ["DUPLICATE", "closed as a duplicate"],
    ]
  ) {
    const item = await status(
      found(
        issue({
          stateReason,
          closer: byPull(48),
          linked: [pr(48, "MERGED")],
        }),
      ).gh,
    );
    assertStringIncludes(item.text, `${words} on 2026-10-29.`);
    assertEquals(item.verdict, "closed without a fix");
    assert(item.text.endsWith("\nVerdict: closed without a fix."), item.text);
  }
});

Deno.test("AC4: open with a merged linked pull request among others", async () => {
  assertEquals(
    await text(
      issue({
        ...OPEN,
        linked: [pr(5, "CLOSED"), pr(6, "OPEN"), pr(7, "MERGED")],
      }),
    ),
    [
      "Issue 44 in example/widgets: open.",
      "Linked pull request #5: closed without merging.",
      "Linked pull request #6: open.",
      "Linked pull request #7: merged on 2026-10-29, merge commit 8888888.",
      "Verdict: open with a merged fix: pull request #7, merge commit 8888888.",
    ].join("\n"),
  );
});

Deno.test("AC4: reopened after the merge, with what closed it before left out", async () => {
  const t = await text(
    issue({
      ...OPEN,
      stateReason: "REOPENED",
      events: [{ closer: byPull(7) }],
      reopenedAt: "2026-11-02T08:00:00Z",
      linked: [pr(7, "MERGED")],
    }),
  );
  assertStringIncludes(
    t,
    "merge commit 8888888; the issue was reopened after that, 2026-11-02.",
  );
  assert(!t.includes("Closed by"), t);
  assertStringIncludes(t, "Verdict: open with a merged fix: pull request #7");
});

Deno.test("AC4: reopened before the merge is not said to be after it", async () => {
  const t = await text(
    issue({
      ...OPEN,
      stateReason: "REOPENED",
      reopenedAt: "2026-10-01T08:00:00Z",
      linked: [pr(7, "MERGED")],
    }),
  );
  assert(!t.includes("reopened"), t);
});

Deno.test("AC4: merged into another branch, and in another repository", async () => {
  assertStringIncludes(
    await text(
      issue({
        ...OPEN,
        linked: [
          pr(7, "MERGED", {
            baseRefName: "de\u0007v",
            repository: {
              nameWithOwner: "other/lib",
              defaultBranchRef: { name: "main" },
            },
          }),
        ],
      }),
    ),
    "Linked pull request other/lib#7: merged into dev on 2026-10-29, merge commit 8888888.",
  );
});

Deno.test("AC5: nothing linked, closed by a commit", async () => {
  assertEquals(
    await text(issue({ closer: byCommit(sha("f")) })),
    [
      "Issue 44 in example/widgets: closed as completed on 2026-10-29.",
      "Closed by commit fffffff.",
      NONE,
      "Verdict: done.",
    ].join("\n"),
  );
});

Deno.test("AC5: nothing linked, closed by hand", async () => {
  assertEquals(
    await text(issue()),
    [
      "Issue 44 in example/widgets: closed as completed on 2026-10-29.",
      "Closed by hand.",
      NONE,
      "Verdict: done, but GitHub shows no commit or pull request for the fix.",
    ].join("\n"),
  );
});

Deno.test("AC5: nothing linked, still open", async () => {
  assertEquals(
    await text(issue(OPEN)),
    ["Issue 44 in example/widgets: open.", NONE, "Verdict: not done."].join(
      "\n",
    ),
  );
});

Deno.test("AC5: by hand with a linked pull request doesn't say there is none", async () => {
  assertEquals(
    await verdict(issue({ linked: [pr(8, "CLOSED")] })),
    "Verdict: done, but no linked pull request is merged.",
  );
  assertEquals(
    await verdict(issue({ linked: [null], total: 1 })),
    "Verdict: done, but not all its linked pull requests could be checked.",
  );
  assertEquals(
    await verdict(issue({ linked: [pr(8, "MERGED"), null], total: 2 })),
    "Verdict: done.",
  );
});

Deno.test("linked pull requests that can't be read are never called none", async () => {
  const t = await text(issue({ ...OPEN, linked: [null], total: 1 }));
  assert(!t.includes(NONE), t);
  assertStringIncludes(t, "1 linked pull request could not be read.");
  assertStringIncludes(
    t,
    "Verdict: not done, as far as can be told: not all its linked pull requests could be checked.",
  );
  // GitHub also reports each one it refuses as an error of its own.
  const refused = [{
    type: "FORBIDDEN",
    message: "no",
    path: ["repository", "issueOrPullRequest", "linked", "nodes", 1],
  }];
  assertStringIncludes(
    await text(
      issue({ ...OPEN, linked: [pr(7, "MERGED"), null], total: 2 }),
      refused,
    ),
    "Verdict: open with a merged fix: pull request #7",
  );
  assertStringIncludes(
    await text(issue({ linked: [pr(7, "OPEN")], total: 130 })),
    "129 linked pull requests could not be read.",
  );
});

Deno.test("20 linked pull requests are written out; the record has them all", async () => {
  const linked = Array.from({ length: 23 }, (_, i) => pr(i + 1, "CLOSED"));
  const item = await status(found(issue({ ...OPEN, linked })).gh);
  assertEquals(item.linked.length, 23);
  assertEquals(item.text.match(/^Linked pull request/gm)?.length, 20);
  assertStringIncludes(
    item.text,
    "3 more linked pull requests are not listed.",
  );
  // One that is merged beyond the 20 still decides, and is named.
  assertStringIncludes(
    await text(issue({ ...OPEN, linked: [...linked, pr(99, "MERGED")] })),
    "Verdict: open with a merged fix: pull request #99, merge commit 8888888.",
  );
});

Deno.test("what closed it: another repository, a project, nothing told", async () => {
  const line = async (more: Parameters<typeof issue>[0]) =>
    (await text(issue(more))).split("\n")[1];
  assertEquals(
    await line({ closer: byCommit(sha("b"), "other/lib") }),
    "Closed by commit bbbbbbb in other/lib.",
  );
  assertEquals(
    await line({ closer: byPull(3, "other/lib") }),
    "Closed by pull request other/lib#3.",
  );
  assertEquals(
    await line({ closer: { __typename: "ProjectV2" } }),
    "Closed by a project's automation.",
  );
  assertEquals(
    await line({ events: [] }),
    "GitHub does not say what closed it.",
  );
  assertEquals(
    await line({ closer: { __typename: "Later" } }),
    "GitHub does not say what closed it.",
  );
});

Deno.test("a closer GitHub refuses to show is not called by hand", async () => {
  const t = await text(issue(), [{
    type: "FORBIDDEN",
    message: "no",
    path: ["repository", "issueOrPullRequest", "closed", "nodes", 0, "closer"],
  }]);
  assertStringIncludes(t, "What closed it could not be read.");
  assert(!t.includes("by hand"), t);
  assert(t.endsWith("Verdict: done."), t);
});

Deno.test("closed with no reason counts as completed; an unknown one gets no verdict", async () => {
  const none = await text(
    issue({ stateReason: null, closer: byCommit(sha("c")) }),
  );
  assertStringIncludes(
    none,
    "closed on 2026-10-29. GitHub gives no reason, so it counts as completed.",
  );
  assert(none.endsWith("Verdict: done."), none);
  const item = await status(found(issue({ stateReason: "LA\u0007TER" })).gh);
  assertStringIncludes(
    item.text,
    "closed on 2026-10-29, with the reason LATER.",
  );
  assert(
    item.text.endsWith("Verdict: none, as that reason is not known here."),
  );
  assertEquals(item.verdict, null);
});

Deno.test("a merged pull request without a merge commit says so", async () => {
  const t = await text(
    issue({ ...OPEN, linked: [pr(7, "MERGED", { mergeCommit: null })] }),
  );
  assertStringIncludes(t, "merged on 2026-10-29, merge commit not given.");
  assertStringIncludes(t, "pull request #7, merge commit not given.");
});

Deno.test("AC6: a missing number and a missing repository are not found", async () => {
  const number = found(null, [{
    type: "NOT_FOUND",
    path: ["repository", "issueOrPullRequest"],
    message:
      "Could not resolve to an issue or pull request with the number of 44.",
  }]);
  assertEquals(
    (await status(number.gh)).text,
    "Issue 44 was not found in example/widgets.",
  );
  const repo = answering({
    code: 1,
    stdout: JSON.stringify({
      data: { repository: null },
      errors: [{
        type: "NOT_FOUND",
        path: ["repository"],
        message:
          "Could not resolve to a Repository with the name 'example/widgets'.",
      }],
    }),
    stderr: "gh: Could not resolve to a Repository",
  });
  assertEquals(
    (await status(repo.gh)).text,
    "example/widgets does not exist on GitHub, or gh's sign-in can't see it.",
  );
});

Deno.test("no sign-in, no network, an odd error and the time limit fail, on one line", async () => {
  const fails = async (r: Partial<GhResult>, words: string) => {
    const e = await assertRejects(() => status(answering(r).gh), Error);
    assertStringIncludes(e.message, words);
    assert(!e.message.includes("\n"), e.message);
  };
  await fails(
    { code: 4, stderr: "To get started,\nrun: gh auth login" },
    "gh auth login",
  );
  await fails(
    { code: 1, stderr: "error connecting to api.github.com" },
    "connecting",
  );
  await fails({ code: null, timedOut: true }, "within 7 seconds");
  await fails({
    code: 1,
    stdout: JSON.stringify({ errors: [{ message: "rate limit" }] }),
  }, "rate limit");
  await assertRejects(
    () =>
      status(
        found(issue(), [{
          message: "oops",
          path: ["repository", "issueOrPullRequest", "linked"],
        }]).gh,
      ),
    Error,
    "oops",
  );
});

Deno.test("AC7: one GraphQL query, which can only read, and nothing slips into it", async () => {
  const { gh, calls } = found(issue());
  await status(gh, 44);
  assertEquals(calls.length, 1);
  const [args] = calls;
  assertEquals(args.slice(0, 4), [
    "api",
    "--hostname",
    "github.com",
    "graphql",
  ]);
  const query = args.find((a) => a.startsWith("query="))!;
  assertMatch(query, /^query=query Status\(/);
  assert(!/mutation|title|body|login/i.test(query), query);
  assertStringIncludes(query, "issueOrPullRequest(number: 44)");
  // Without it GitHub leaves closed, unmerged pull requests out.
  assertStringIncludes(query, "includeClosedPrs: true");
  assert(args.includes("owner=example") && args.includes("name=widgets"));
  for (const number of [0, -1, 1.5, 2 ** 31, "44", NaN]) {
    assertEquals(
      StatusArgsSchema.safeParse({ repo: REPO, number }).success,
      false,
    );
  }
  await assertRejects(() => status(gh, 44, 'a/b") { x }'), Error, "owner/name");
  assertEquals(calls.length, 1);
});

Deno.test("AC8: a pull request's number", async () => {
  const pull = (state: string, more: Json = {}) => ({
    __typename: "PullRequest",
    number: 44,
    pullState: state,
    mergedAt: null,
    mergeCommit: null,
    repository: { nameWithOwner: REPO },
    ...more,
  });
  const start = "44 in example/widgets is a pull request, not an issue: ";
  assertEquals(await text(pull("OPEN")), `${start}open.`);
  assertEquals(await text(pull("CLOSED")), `${start}closed without merging.`);
  const item = await status(
    found(
      pull("MERGED", {
        mergedAt: "2026-11-16T14:40:48Z",
        mergeCommit: { oid: sha("9") },
      }),
    ).gh,
  );
  assertEquals(
    item.text,
    `${start}merged on 2026-11-16, merge commit 9999999.`,
  );
  assertEquals(item.kind, "pull-request");
  assertEquals(item.verdict, null);
});

Deno.test("AC9: status between two snapshots changes neither the next answer nor what is kept", async () => {
  const both = await Promise.all([false, true].map(async (between) => {
    const world = new World();
    world.issues = [{ number: 1, createdAt: "2026-12-01T00:00:00Z" }];
    const store = new Store();
    await store.run(world);
    if (between) await status(found(issue()).gh);
    world.at("2026-12-22T13:00:00Z");
    world.issues.push({ number: 2, createdAt: "2026-12-22T12:30:00Z" });
    return { answer: await store.text(world), kept: store.kept() };
  }));
  assertEquals(both[1], both[0]);
  assertStringIncludes(both[0].answer, "1 opened");
});

const tag = async () => {
  const wf = parse(
    await Deno.readTextFile(
      new URL(
        "../../workflows/workflow-issue-status-recipe.yaml",
        import.meta.url,
      ),
    ),
  ) as {
    tags: { puddlerouterRecipe: string };
    jobs: Array<{ steps: Array<{ task: Json }> }>;
  };
  return {
    tag: JSON.parse(wf.tags.puddlerouterRecipe),
    task: wf.jobs[0].steps[0].task,
  };
};

Deno.test("the recipe takes both agreed phrases, and the short form", async () => {
  const { tag: t, task } = await tag();
  const pattern = new RegExp(`^(?:${t.pattern})$`, "i");
  const pieces = (s: string) => pattern.exec(s)?.slice(1) ?? null;
  const url = "https://github.com/puddle-works/";
  for (
    const [phrase, want] of [
      [`${url}puddlerouter/issues/44 - is this done?`, [
        "puddle-works/puddlerouter",
        "44",
      ]],
      [`${url}puddleworks-capture/issues/89 - is this done?`, [
        "puddle-works/puddleworks-capture",
        "89",
      ]],
      [`${url}puddlerouter/issues/44#issuecomment-12 is this done`, [
        "puddle-works/puddlerouter",
        "44",
      ]],
      ["o/r.js#7 - Is This Done?", ["o/r.js", "7"]],
      ["o/r#999999 is this done", ["o/r", "999999"]],
    ] as Array<[string, string[]]>
  ) assertEquals(pieces(phrase), want, phrase);
  for (
    const phrase of [
      "is this done?",
      "#44 - is this done?",
      "o/r#1234567 - is this done?",
      "o/r#0 - is this done?",
      `${url}puddlerouter/pull/48 - is this done?`,
      `${url}puddlerouter/issues - is this done?`,
      `${url}puddlerouter/issues/44 - is this done? if so close it`,
      `close ${url}puddlerouter/issues/44 - is this done?`,
      "https://gitlab.com/o/r/issues/4 - is this done?",
      "open issues in o/r",
    ]
  ) assertEquals(pieces(phrase), null, phrase);
  assertEquals(t.inputs, {
    repo: { capture: 1, as: "repo" },
    number: { capture: 2, as: "int" },
  });
  assertEquals(t.dataName, "status");
  assertEquals(t.each, { path: "items", line: "{text}" });
  assertEquals(t.template, "{lines}");
  assertEquals(t.empty, NONE);
  assertMatch(t.source.url, /7e13a390-c02b-4313-9dbe-93f8655f3f27$/);
  assertEquals(t.source.version, 2);
  assertEquals(task.methodName, "status");
  assertEquals(task.modelIdOrName, "issue-snapshot-model");
});

Deno.test("the manifest ships the recipe, at the model's version, as read-only", async () => {
  const manifest = parse(
    await Deno.readTextFile(new URL("../../manifest.yaml", import.meta.url)),
  ) as { version: string; labels: string[]; workflows: string[] };
  assertEquals(manifest.version, model.version);
  assertEquals(model.upgrades.at(-1)?.toVersion, model.version);
  assertEquals(model.upgrades.at(-1)?.upgradeAttributes({ a: 1 }), { a: 1 });
  assert(manifest.workflows.includes("workflow-issue-status-recipe.yaml"));
  assert(manifest.labels.includes("effects-read"));
});
