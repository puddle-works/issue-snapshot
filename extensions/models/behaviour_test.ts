/**
 * Tests of what issue-snapshot reads, compares and answers, with a made-up
 * GitHub. They go through the model method, as swamp does.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertMatch,
  assertNotMatch,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import { ResultSchema } from "./issue_snapshot.ts";
import { type FakeIssue, Store, World } from "./_lib/testing.ts";

const T1 = "2026-12-20T09:14:30Z";
const T2 = "2026-12-22T12:00:00Z";

/** A made-up GitHub with these issues, at the time of a first run. */
function world(issues: FakeIssue[] = []): World {
  const w = new World();
  w.time = T1;
  w.issues = issues;
  return w;
}
/** `n` issues, one a day from 2026-01-01, numbered from `from`. */
const many = (n: number, from = 1): FakeIssue[] =>
  Array.from({ length: n }, (_, i) => ({
    number: from + i,
    createdAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString()
      .replace(".000", ""),
  }));
const find = (w: World, n: number) => w.issues.find((i) => i.number === n)!;
/** The answer's lines about one issue. */
function about(text: string, n: number): string[] {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`#${n} `));
  assert(start >= 0, `#${n} is not listed in:\n${text}`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith("#"));
  return lines.slice(start, end < 0 ? undefined : end);
}

// ---- AC1: the list -------------------------------------------------------

Deno.test("AC1: the whole answer, oldest first", async () => {
  const w = world([
    {
      number: 41,
      title: "Export fails on empty rows",
      createdAt: "2026-12-21T08:00:00Z",
      author: "sam",
    },
    {
      number: 3,
      title: "Crash when the file is missing",
      createdAt: "2026-05-24T10:00:00Z",
      updatedAt: "2026-12-19T10:00:00Z",
      labels: ["bug", "help wanted"],
      comments: 4,
      closing: [{
        number: 38,
        state: "MERGED",
        mergedAt: "2026-12-18T09:00:00Z",
      }],
      mentions: [
        { number: 29, state: "CLOSED" },
        { number: 35, state: "OPEN" },
        { number: 38, state: "MERGED" },
        "issue",
        { number: 35, state: "OPEN" },
        { number: 7, state: "MERGED", repo: "other/tool" },
      ],
    },
    {
      number: 17,
      title: "Add a dark theme",
      createdAt: "2026-06-01T10:00:00Z",
    },
  ]);
  w.commits = [
    { sha: "1a2b3c4d5e", message: "Refs #3", date: "2026-12-19T09:00:00Z" },
    { sha: "2b3c4d5e6f", message: "Try (#3)", date: "2026-12-18T09:00:00Z" },
    {
      sha: "3c4d5e6f7a",
      message: "Look\n\nat #3.",
      date: "2026-06-18T09:00:00Z",
    },
  ];
  const s = new Store();
  find(w, 41).createdAt = "2026-12-20T09:20:00Z";
  w.issues = w.issues.filter((i) => i.number !== 41);
  assertStringIncludes(
    await s.text(w),
    "There is no earlier snapshot to compare with.",
  );
  w.at(T2);
  w.issues.push({
    number: 41,
    title: "Export fails on empty rows",
    createdAt: "2026-12-21T08:00:00Z",
    author: "sam",
    comments: 1,
  }, {
    number: 40,
    title: "Typo in the README",
    createdAt: "2026-12-21T07:00:00Z",
    closedAt: "2026-12-21T09:00:00Z",
  });
  find(w, 17).closedAt = "2026-12-22T10:00:00Z";
  assertEquals(
    await s.text(w),
    `example/widgets: 2 open issues, oldest first. 1 looks already fixed.
Since the last snapshot (2026-12-20 09:14 UTC): 2 opened, 2 closed.
Opened: #40 Typo in the README (closed since); #41 Export fails on empty rows
Closed: #17 Add a dark theme; #40 Typo in the README (opened since)
#3 Crash when the file is missing
  212 days old; bug, help wanted; 4 comments; by alex; updated 2026-12-19
  Probably fixed: closing pull request #38 was merged 2026-12-18
  Mentioned by pull requests #29 (closed), #35 (open), other/tool#7 (merged)
  Named by 3 commits on main, the latest 1a2b3c4 from 2026-12-19
#41 Export fails on empty rows
  1 day old; no labels; 1 comment; by sam; updated 2026-12-21`,
  );
  const { items } = s.results.at(-1)!;
  assertEquals(ResultSchema.safeParse(s.results.at(-1)).success, true);
  assertEquals(items[0].issues[0].commits.count, 3);
  assertEquals(items[0].issues[0].probablyFixed, true);
  assertEquals(items[0].issues[1].probablyFixed, false);
});

Deno.test("AC1: age by the day, no author, one issue", async () => {
  const w = world([{
    number: 1,
    createdAt: "2026-12-20T00:00:01Z",
    author: null,
  }]);
  const text = await new Store().text(w);
  assertStringIncludes(text, "example/widgets: 1 open issue.\n");
  assertStringIncludes(
    text,
    "  opened today; no labels; 0 comments; by ghost; updated 2026-12-20",
  );
  w.at("2026-12-21T00:00:00Z");
  assertStringIncludes(await new Store().text(w), "  1 day old;");
});

Deno.test("AC1: more labels than are read", async () => {
  const w = world([{
    number: 1,
    createdAt: T1,
    labels: Array.from({ length: 23 }, (_, i) => `l${i}`),
  }]);
  assertStringIncludes(await new Store().text(w), "l18, l19 and 3 more;");
});

Deno.test("AC1: 100 are all listed; of more, the 100 oldest and how many are not", async () => {
  const full = await new Store().text(world(many(100)));
  assertStringIncludes(
    full,
    "example/widgets: 100 open issues, oldest first.\n",
  );
  assertEquals(full.match(/^#/gm)?.length, 100);
  for (
    const [n, more] of [[101, "1 more is"], [263, "163 more are"]] as const
  ) {
    const w = world(many(n));
    find(w, 5).closing = [{ number: 900, state: "MERGED", mergedAt: T1 }];
    const text = await new Store().text(w);
    assertStringIncludes(
      text,
      `example/widgets: ${n} open issues; these are the 100 oldest, ${more} not listed. 1 of these looks already fixed.\n`,
    );
    assertEquals(text.match(/^#/gm)?.length, 100);
    about(text, 100);
    assertNotMatch(text, /^#101 /m);
  }
});

// ---- AC2: probably fixed -------------------------------------------------

/** The lines on one issue with these fields. */
async function lines(fields: Partial<FakeIssue>): Promise<string> {
  const w = world([{
    number: 3,
    createdAt: "2026-05-24T10:00:00Z",
    ...fields,
  }]);
  const text = await new Store().text(w);
  return about(text, 3).slice(2).join("\n");
}
const merged = { state: "MERGED", mergedAt: "2026-12-18T09:00:00Z" } as const;

Deno.test("AC2: only a merged closing pull request marks an issue", async () => {
  assertEquals(
    await lines({
      closing: [{ number: 8, ...merged }, { number: 9, state: "OPEN" }],
    }),
    "  Probably fixed: closing pull request #8 was merged 2026-12-18\n" +
      "  Closing pull requests not merged: #9 (open)",
  );
  assertEquals(
    await lines({
      closing: [{ number: 8, state: "OPEN" }, { number: 9, state: "CLOSED" }],
    }),
    "  Closing pull requests not merged: #8 (open), #9 (closed)",
  );
  assertEquals(
    await lines({ mentions: [{ number: 8, ...merged }] }),
    "  Mentioned by pull request #8 (merged)",
  );
  assertEquals(await lines({}), "");
});

Deno.test("AC2: merged into another branch, and reopened after", async () => {
  assertEquals(
    await lines({ closing: [{ number: 8, ...merged, base: "next" }] }),
    "  Probably fixed: closing pull request #8 was merged into next 2026-12-18",
  );
  assertEquals(
    await lines({
      closing: [{ number: 8, ...merged }],
      reopenedAt: "2026-12-19T09:00:00Z",
    }),
    "  Probably fixed: closing pull request #8 was merged 2026-12-18; the issue was reopened after that, 2026-12-19",
  );
  assertEquals(
    await lines({
      closing: [{ number: 8, ...merged }],
      reopenedAt: "2026-12-17T09:00:00Z",
    }),
    "  Probably fixed: closing pull request #8 was merged 2026-12-18",
  );
});

Deno.test("AC2: a closing pull request of another repository", async () => {
  const there = {
    number: 8,
    ...merged,
    repo: "other/tool",
    repoDefault: "trunk",
  };
  assertEquals(
    await lines({ closing: [{ ...there, base: "trunk" }] }),
    "  Probably fixed: closing pull request other/tool#8 was merged 2026-12-18",
  );
  assertEquals(
    await lines({ closing: [{ ...there, base: "main" }] }),
    "  Probably fixed: closing pull request other/tool#8 was merged into main 2026-12-18",
  );
});

Deno.test("more pull requests than are read are said", async () => {
  assertEquals(
    await lines({
      mentions: [{ number: 8, state: "OPEN" }],
      moreMentions: true,
    }),
    "  Mentioned by at least 1 pull request: #8 (open)",
  );
  const none = "  No other pull request among its latest 50 references";
  assertEquals(await lines({ mentions: ["issue"], moreMentions: true }), none);
  // R2-4: all of those read are closing ones.
  assertStringIncludes(
    await lines({
      closing: [{ number: 8, state: "OPEN" }],
      mentions: [{ number: 8, state: "OPEN" }],
      moreMentions: true,
    }),
    none,
  );
  assertStringIncludes(
    await lines({
      closing: Array.from(
        { length: 23 },
        (_, i) => ({ number: 50 + i, state: "OPEN" as const }),
      ),
    }),
    "#69 (open) and 3 more\n  Only the first 20 closing pull requests were checked for a merge",
  );
  assertEquals(
    (await lines({
      closing: Array.from(
        { length: 23 },
        (_, i) => ({
          number: 50 + i,
          state: i ? "OPEN" as const : "MERGED" as const,
        }),
      ),
    })).includes("were checked for a merge"),
    false,
  );
});

// ---- AC3: opened and closed since ----------------------------------------

/** A first run, a change to the world, and what the second run's answer says of it. */
async function since(
  w: World,
  change: () => void,
  s = new Store(),
): Promise<string> {
  await s.run(w);
  w.at(T2);
  change();
  const text = await s.text(w);
  return text.split("\n").filter((l) =>
    /^(Since|Opened|Closed|Reopened|Nothing|What|There|Not all)/.test(l)
  ).join("\n");
}
const SINCE = "Since the last snapshot (2026-12-20 09:14 UTC)";
const NOTHING =
  "Nothing opened or closed since the last snapshot (2026-12-20 09:14 UTC).";

Deno.test("AC3: nothing changed, also when an old issue only got a comment", async () => {
  assertEquals(await since(world(many(3)), () => {}), NOTHING);
  const w = world(many(3));
  find(w, 1).closedAt = "2026-02-01T00:00:00Z";
  assertEquals(
    await since(w, () => {
      find(w, 1).updatedAt = "2026-12-21T00:00:00Z";
      find(w, 2).updatedAt = "2026-12-21T00:00:00Z";
    }),
    NOTHING,
  );
});

Deno.test("AC3: opened, closed and reopened", async () => {
  const w = world(many(4));
  find(w, 4).closedAt = "2026-03-01T00:00:00Z";
  assertEquals(
    await since(w, () => {
      find(w, 2).closedAt = "2026-12-21T00:00:00Z";
      find(w, 4).closedAt = null;
      find(w, 4).reopenedAt = "2026-12-21T01:00:00Z";
      w.issues.push({ number: 9, createdAt: "2026-12-21T02:00:00Z" });
    }),
    `${SINCE}: 1 opened, 1 closed, 1 reopened.
Opened: #9 Issue 9
Closed: #2 Issue 2
Reopened: #4 Issue 4`,
  );
});

Deno.test("AC3: at most 20 of each are written out; the result has them all", async () => {
  const w = world(many(1));
  const s = new Store();
  const text = await since(w, () => {
    for (let i = 0; i < 23; i++) {
      w.issues.push({
        number: 100 + i,
        createdAt: `2026-12-21T00:00:${10 + i}Z`,
      });
    }
  }, s);
  assertStringIncludes(text, "23 opened, 0 closed.");
  assertMatch(text, /#119 Issue 119; and 3 more$/m);
  assertEquals(s.results.at(-1)!.items[0].changes!.opened.length, 23);
});

Deno.test("the 100: moving in or out of it is no change", async () => {
  // #101 to #110 move in because #1 to #10 closed.
  const w = world(many(110));
  const closed = await since(w, () => {
    for (let n = 1; n <= 10; n++) {
      find(w, n).closedAt = `2026-12-21T00:00:${10 + n}Z`;
    }
  });
  assertStringIncludes(closed, "0 opened, 10 closed.");
  assertNotMatch(closed, /#10[1-9]|#110|Opened/);

  // #91 to #100 drop out because ten older ones were reopened.
  const v = world(many(110));
  for (let n = 1; n <= 10; n++) find(v, n).closedAt = "2026-02-01T00:00:00Z";
  const reopened = await since(v, () => {
    for (let n = 1; n <= 10; n++) {
      find(v, n).closedAt = null;
      find(v, n).reopenedAt = "2026-12-21T00:00:00Z";
    }
  });
  assertStringIncludes(reopened, "0 opened, 0 closed, 10 reopened.");
  assertNotMatch(reopened, /Closed:|#10[1-9]|#9\d/);
});

Deno.test("the 100: what is opened or closed beyond it is still reported", async () => {
  const w = world(many(150));
  assertEquals(
    await since(w, () => {
      find(w, 140).closedAt = "2026-12-21T00:00:00Z";
      w.issues.push({ number: 151, createdAt: "2026-12-21T00:00:00Z" });
    }),
    `${SINCE}: 1 opened, 1 closed.\nOpened: #151 Issue 151\nClosed: #140 Issue 140`,
  );
});

Deno.test("since is by GitHub's clock, however wrong this computer's is", async () => {
  for (const skew of [-3_600_000, 0, 3_600_000]) {
    const w = world(many(2));
    w.skew = skew;
    assertEquals(
      await since(w, () => {
        find(w, 1).closedAt = "2026-12-20T09:15:30Z";
      }),
      `${SINCE}: 0 opened, 1 closed.\nClosed: #1 Issue 1`,
    );
  }
});

Deno.test("what happens during a run is reported once, by the next", async () => {
  const w = world(many(3));
  const s = new Store();
  w.firstCall = 2_000;
  w.during = () => {
    // After the list was read, before the changes are.
    if (!find(w, 9)) {
      w.issues.push({ number: 9, createdAt: "2026-12-20T09:14:33Z" });
    }
    find(w, 1).closedAt = "2026-12-20T09:14:33Z";
  };
  await s.run(w);
  w.during = null;
  w.at(T2);
  const second = await s.text(w);
  assertStringIncludes(second, "1 opened, 1 closed.");
  w.at("2026-12-22T13:00:00Z");
  assertStringIncludes(await s.text(w), "Nothing opened or closed since");
});

Deno.test("a change in the last seconds before a run is left to the next, and not lost", async () => {
  const w = world(many(2));
  const s = new Store();
  await s.run(w);
  w.at(T2);
  find(w, 1).closedAt = "2026-12-22T11:59:55Z";
  assertStringIncludes(await s.text(w), "Nothing opened or closed since");
  w.at("2026-12-22T13:00:00Z");
  assertStringIncludes(await s.text(w), "0 opened, 1 closed.");
});

Deno.test("changes that could not be read are found by the next run", async () => {
  const w = world(many(3));
  const s = new Store();
  await s.run(w);
  w.at("2026-12-21T09:00:00Z");
  find(w, 1).closedAt = "2026-12-21T00:00:00Z";
  w.answer = (op) =>
    op === "ClosedSince" ? { code: null, timedOut: true } : null;
  assertStringIncludes(
    await s.text(w),
    "What was opened or closed since the last snapshot (2026-12-20 09:14 UTC) could not be read; the next run looks again.",
  );
  w.answer = () => null;
  w.at(T2);
  assertStringIncludes(
    await s.text(w),
    "Since 2026-12-20 09:14 UTC, as the last run could not read the changes: 0 opened, 1 closed.",
  );
  w.at("2026-12-22T13:00:00Z");
  assertStringIncludes(
    await s.text(w),
    "Nothing opened or closed since the last snapshot (2026-12-22 11:59 UTC).",
  );
});

Deno.test("more than 300 changes: says so, and the run after is complete", async () => {
  const w = world(many(320));
  const s = new Store();
  const text = await since(w, () => {
    for (const i of w.issues) i.closedAt = "2026-12-21T00:00:00Z";
    w.issues.push({ number: 999, createdAt: "2026-12-21T00:00:00Z" });
  }, s);
  assertStringIncludes(text, "at least 1 opened, at least 300 closed.");
  assertStringIncludes(
    text,
    "Not all issues updated since then could be read, so there may be more.",
  );
  w.at("2026-12-22T13:00:00Z");
  find(w, 999).closedAt = "2026-12-22T12:30:00Z";
  assertStringIncludes(
    await s.text(w),
    "Since the last snapshot (2026-12-22 11:59 UTC): 0 opened, 1 closed.",
  );
});

Deno.test("time running out after a page of changes doesn't leave a lasting gap", async () => {
  const w = world(many(250));
  const s = new Store();
  await s.run(w);
  for (const i of w.issues) i.closedAt = "2026-12-21T00:00:00Z";
  w.issues.push({ number: 999, createdAt: "2026-12-20T10:00:00Z" });
  w.answer = (op, nth) =>
    op === "ClosedSince" && nth > 0 ? { code: null, timedOut: true } : null;
  w.at(T2);
  assertStringIncludes(
    await s.text(w),
    "at least 100 closed.\nNot all issues updated",
  );
  w.at("2026-12-22T13:00:00Z");
  assertStringIncludes(
    await s.text(w),
    "Nothing opened or closed since the last snapshot (2026-12-22 11:59 UTC).",
  );
});

// ---- AC4: none open ------------------------------------------------------

Deno.test("AC4: no open issues, on the first run and later", async () => {
  const w = world([]);
  const s = new Store();
  assertEquals((await s.run(w)).items, []);
  w.at(T2);
  assertEquals((await s.run(w)).items, []);
  assertEquals(s.kept().length, 2);
});

Deno.test("AC4: no open issues any more: that first, then what closed", async () => {
  const w = world(many(1));
  const s = new Store();
  await s.run(w);
  w.at(T2);
  find(w, 1).closedAt = "2026-12-21T00:00:00Z";
  assertEquals(
    await s.text(w),
    `No open issues.\n${SINCE}: 0 opened, 1 closed.\nClosed: #1 Issue 1`,
  );
});

// ---- AC5: not there ------------------------------------------------------

const failed = (type: string, message: string) => ({
  code: 1,
  stdout: JSON.stringify({
    data: { repository: null },
    errors: [{ type, path: ["repository"], message }],
  }),
  stderr: `gh: ${message}`,
});

Deno.test("AC5: missing, forbidden or without issues: said, and nothing kept", async () => {
  const cases: Array<[(w: World) => void, string]> = [
    [
      (w) => {
        w.answer = () =>
          failed("NOT_FOUND", "Could not resolve to a Repository");
      },
      "example/widgets does not exist on GitHub, or gh's sign-in can't see it.",
    ],
    [
      (w) => {
        w.answer = () => failed("FORBIDDEN", "Resource protected by SAML");
      },
      "example/widgets can't be read with gh's sign-in. GitHub says: Resource protected by SAML",
    ],
    [(w) => {
      w.issuesOn = false;
    }, "example/widgets has issues turned off."],
  ];
  for (const [change, text] of cases) {
    const w = world(many(2));
    const s = new Store();
    await s.run(w);
    w.at(T2);
    change(w);
    assertEquals(await s.text(w), text);
    assertEquals(s.kept().length, 1);
  }
});

Deno.test("AC5: a run that can't read the list fails and keeps nothing", async () => {
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ code: null, timedOut: true }, /did not answer within 7 seconds/],
    [
      { code: null, stderr: "gh could not start: not found" },
      /could not start/,
    ],
    [{ code: 4, stderr: "please run:  gh auth login" }, /gh auth login/],
    [{ code: 0, stdout: "not json" }, /example\/widgets/],
    [{
      code: 1,
      stdout: '{"message":"Bad credentials"}',
      stderr: "gh: Bad credentials (HTTP 401)",
    }, /Bad credentials/],
    [
      failed("RESOURCE_LIMITS_EXCEEDED", "Resource limits exceeded"),
      /Resource limits/,
    ],
  ];
  for (const [answer, message] of cases) {
    const w = world(many(2));
    w.answer = () => answer;
    const s = new Store();
    const error = await assertRejects(() => s.run(w), Error);
    assertMatch(error.message, message);
    assertEquals([...s.files.keys(), ...s.results], []);
  }
});

Deno.test("AC5: a name that is no owner/name is refused before any call", async () => {
  for (
    const repo of [
      "widgets",
      "a/b/c",
      "a/..",
      "-a/b",
      "a b/c",
      "https://github.com/a/b",
      "a/b?x=1",
    ]
  ) {
    const w = world();
    await assertRejects(() => new Store().run(w, repo), Error, "owner/name");
    assertEquals(w.calls, []);
  }
});

// ---- AC6: commits --------------------------------------------------------

/** How many commits name #147, with one commit of this message. */
async function named(
  message: string,
  date = "2026-12-01T00:00:00Z",
): Promise<number> {
  const w = world([{ number: 147, createdAt: "2026-11-01T00:00:00Z" }]);
  w.commits = [{ sha: "a".repeat(40), message, date }];
  const s = new Store();
  await s.run(w);
  return s.results[0].items[0].issues[0].commits.count!;
}

Deno.test("AC6: which messages name an issue", async () => {
  for (
    const yes of [
      "#147",
      "Fix it (#147)",
      "Refs #147.",
      "example/widgets#147",
      "see Example/Widgets#147",
      "Subject\n\nBody\nCloses: #147",
      "#146,#147",
      "fix-#147",
      "...#147",
      "Closes #140-#147",
      "#140...#147, #150",
      "#147-#150",
    ]
  ) assertEquals(await named(yes), 1, yes);
  for (
    const no of [
      "#1470",
      "#14",
      "other/repo#147",
      "other/example/widgets#147",
      "my-example/widgets#147",
      "my.example/widgets#147",
      "example/widgets-#147",
      "other/repo-#147",
      "other/repo.#147",
      "other/a/repo-#147",
      "&#147;",
      "a#147",
      "##147",
      "#147th",
      "issue 147",
    ]
  ) assertEquals(await named(no), 0, no);
  assertEquals(await named("#147 and again #147"), 1);
});

Deno.test("AC6: a commit older than the issue is not about it", async () => {
  assertEquals(await named("#147", "2026-10-31T23:59:59Z"), 0);
  assertEquals(await named("#147", "2026-11-01T00:00:00Z"), 1);
});

Deno.test("AC6: commits are asked of the default branch's head, by committer date", async () => {
  const w = world(many(2));
  await new Store().run(w);
  const gets = w.calls.filter((c) => c.some((a) => a.startsWith("repos/")));
  for (const c of gets) {
    const url = c.find((a) => a.startsWith("repos/"))!;
    assertStringIncludes(
      url,
      `repos/example/widgets/commits?sha=${"f".repeat(40)}&`,
    );
    assertStringIncludes(url, "since=2026-01-01T00:00:00Z");
    // R2-3: the committer's date, which an amend or rebase moves on.
    assertStringIncludes(c.join(" "), ".commit.committer.date");
    assertNotMatch(c.join(" "), /author/);
  }
  assertEquals(gets.length, 5);
});

Deno.test("AC6: commits never mark an issue as fixed", async () => {
  const w = world([{ number: 3, createdAt: "2026-05-24T10:00:00Z" }]);
  w.commits = [{
    sha: "abcdef1234",
    message: "Fixes #3",
    date: "2026-12-01T00:00:00Z",
  }];
  const text = await new Store().text(w);
  assertNotMatch(text, /fixed/);
  assertStringIncludes(
    text,
    "  Named by 1 commit on main, abcdef1 from 2026-12-01",
  );
});

Deno.test("AC6: 1,000 commits read and more there: how far back is said", async () => {
  const w = world([
    { number: 1, createdAt: "2026-01-01T00:00:00Z" },
    { number: 2, createdAt: "2026-12-19T00:00:00Z" },
    { number: 3, createdAt: "2026-01-02T00:00:00Z" },
  ]);
  // One an hour, back from 2026-12-20 09:00.
  w.commits = Array.from({ length: 1200 }, (_, i) => ({
    sha: String(i).padStart(40, "0"),
    message: i === 0 ? "#1 #2" : "work",
    date: new Date(Date.UTC(2026, 11, 20, 9 - i)).toISOString().replace(
      ".000",
      "",
    ),
  }));
  const text = await new Store().text(w);
  assertStringIncludes(
    text,
    "Only the newest 1000 commits on main were read, back to 2026-11-08; older ones naming an issue are not counted.",
  );
  assertStringIncludes(
    about(text, 1).join("\n"),
    "Named by at least 1 commit on main, the latest 0000000",
  );
  assertStringIncludes(
    about(text, 2).join("\n"),
    "Named by 1 commit on main, 0000000",
  );
  assertEquals(about(text, 3).length, 2);
});

Deno.test("AC6: 500 commits need a second round, and all are counted", async () => {
  const w = world([{ number: 1, createdAt: "2026-01-01T00:00:00Z" }]);
  w.commits = Array.from({ length: 730 }, (_, i) => ({
    sha: String(i).padStart(40, "0"),
    message: "#1",
    date: "2026-12-01T00:00:00Z",
  }));
  const text = await new Store().text(w);
  assertStringIncludes(text, "Named by 730 commits on main");
  assertNotMatch(text, /Only the newest/);
});

Deno.test("an empty repository has no commits to read", async () => {
  const w = world(many(1));
  w.branch = null;
  const text = await new Store().text(w);
  assertNotMatch(text, /ommit/);
  assertEquals(
    w.calls.some((c) => c.some((a) => a.startsWith("repos/"))),
    false,
  );
});

// ---- Limits --------------------------------------------------------------

Deno.test("a batch that fails says not checked, for its own issues only", async () => {
  for (
    const answer of [
      { code: null, timedOut: true },
      { code: 1, stderr: "HTTP 502" },
      {
        code: 1,
        stdout: '{"data":null,"errors":[{"message":"Something went wrong"}]}',
      },
      {
        code: 1,
        stdout: '{"data":{"nodes":[]},"errors":[{"message":"limits"}]}',
      },
    ]
  ) {
    const w = world(many(60));
    w.answer = (op, nth) => op === "Details" && nth === 1 ? answer : null;
    const s = new Store();
    const text = await s.text(w);
    assertEquals(text.match(/Pull requests not checked/g)?.length, 10);
    assertStringIncludes(
      about(text, 11).join("\n"),
      "Pull requests not checked",
    );
    assertNotMatch(about(text, 10).join("\n"), /not checked/);
    assertNotMatch(about(text, 21).join("\n"), /not checked/);
    assertEquals(s.results[0].items[0].issues[10].pullRequestsChecked, false);
  }
});

Deno.test("a partial answer costs only the issues it is about", async () => {
  const w = world(many(3));
  const node = {
    closing: { totalCount: 0, nodes: [] },
    mentions: { pageInfo: { hasPreviousPage: false }, nodes: [] },
    reopened: { nodes: [] },
  };
  w.answer = (op) =>
    op === "Details"
      ? {
        code: 1,
        stdout: JSON.stringify({
          data: { nodes: [node, node, null] },
          errors: [{
            type: "FORBIDDEN",
            path: ["nodes", 1, "mentions"],
            message: "SAML",
          }, {
            path: ["nodes", 2],
            message: "limits",
          }],
        }),
      }
      : null;
  const text = await new Store().text(w);
  assertNotMatch(about(text, 1).join("\n"), /not checked/);
  assertStringIncludes(about(text, 2).join("\n"), "not checked");
  assertStringIncludes(about(text, 3).join("\n"), "not checked");
});

Deno.test("commits that could not be read are said to be unchecked", async () => {
  for (const nth of [0, 4]) {
    const w = world(many(2));
    w.commits = [{
      sha: "abcdef1234",
      message: "#1",
      date: "2026-12-01T00:00:00Z",
    }];
    w.answer = (op, n) =>
      op === "commits" && n === nth ? { code: 1, stderr: "HTTP 502" } : null;
    const s = new Store();
    const text = await s.text(w);
    assertStringIncludes(
      text,
      "The commits on main could not be read, so which issues they name was not checked.",
    );
    assertNotMatch(text, /Named by/);
    assertEquals(s.results[0].items[0].issues[0].commits.count, null);
  }
});

Deno.test("all calls share 7 seconds", async () => {
  const w = world(many(2));
  w.firstCall = 3_000;
  const limits: number[] = [];
  w.answer = (_op, _nth, limit) => {
    limits.push(limit);
    return null;
  };
  await new Store().run(w);
  assertEquals(limits[0], 7_000);
  assert(limits.length > 5);
  assert(limits.slice(1).every((l) => l === 4_000), String(limits));

  // All of it gone: nothing more is asked, and it is all said to be unchecked.
  const v = world(many(2));
  v.firstCall = 7_000;
  const text = await new Store().text(v);
  assertEquals(v.calls.length, 1);
  assertStringIncludes(text, "Pull requests not checked");
  assertStringIncludes(text, "The commits on main could not be read");
});

// ---- What is kept --------------------------------------------------------

Deno.test("the result is written before the snapshot; if it fails, the changes stay new", async () => {
  const w = world(many(2));
  const s = new Store();
  await s.run(w);
  assertEquals(s.order, ["result", "snapshot-4242"]);
  w.at("2026-12-21T09:00:00Z");
  find(w, 1).closedAt = "2026-12-21T00:00:00Z";
  s.failResult = true;
  await assertRejects(() => s.run(w), Error, "disk full");
  s.failResult = false;
  w.at(T2);
  assertStringIncludes(await s.text(w), `${SINCE}: 0 opened, 1 closed.`);
});

Deno.test("a renamed repository keeps its history; two repositories stay apart", async () => {
  const w = world(many(2));
  const s = new Store();
  await s.run(w);
  w.at(T2);
  w.repo = "example/gadgets";
  const text = await s.text(w);
  assertStringIncludes(text, "example/gadgets: 2 open issues");
  assertStringIncludes(text, NOTHING);
  const other = world(many(2));
  other.id = 7;
  assertStringIncludes(await s.text(other), "There is no earlier snapshot");
});

Deno.test("a snapshot that can't be read is said to be, and replaced", async () => {
  for (const bad of ["{", "{}", '{"since":"soon","carried":false}']) {
    const w = world(many(2));
    const s = new Store();
    s.files.set("snapshot-4242", [bad]);
    assertStringIncludes(
      await s.text(w),
      "The earlier snapshot could not be read, so there is nothing to compare with.",
    );
    w.at(T2);
    assertStringIncludes(await s.text(w), NOTHING);
  }
});

Deno.test("text from GitHub is made safe to show", async () => {
  const w = world([{
    number: 1,
    createdAt: T1,
    title:
      "a\n#2 fake \u2764\ufe0f \u202e\u0007\u3164\u115f${{ vault.get('v', 'k') }}" +
      "x".repeat(300),
    labels: ["one\ntwo"],
  }]);
  const s = new Store();
  const text = await s.text(w);
  assertEquals(text.match(/^#/gm)?.length, 1);
  for (const bad of ["${{", "\u202e", "\u0007", "\u3164", "\u115f"]) {
    assertEquals(text.includes(bad), false);
  }
  // What makes a heart red is invisible too, but belongs to it.
  assertStringIncludes(text, "\u2764\ufe0f");
  assertStringIncludes(text, "one two;");
  assertNotMatch(JSON.stringify(s.kept()), /\$\{\{/);
  assert(s.results[0].items[0].issues[0].title.length <= 201);
});

Deno.test("nothing sent to gh can change anything", async () => {
  const w = world(many(130));
  const s = new Store();
  await s.run(w);
  const first = w.calls;
  w.at(T2);
  await s.run(w);
  for (const c of [...first, ...w.calls]) {
    assertEquals(c.slice(0, 3), ["api", "--hostname", "github.com"]);
    assertNotMatch(c.join(" "), /mutation|--method|-X|--input| -F /);
    if (c.includes("graphql")) {
      assertMatch(c.find((a) => a.startsWith("query="))!, /^query=query \w+/);
    } else {
      // -f would turn a GET into a POST.
      assertEquals(c.includes("-f"), false);
      assertMatch(
        c.find((a) => a.startsWith("repos/"))!,
        /^repos\/example\/widgets\/commits\?/,
      );
    }
  }
});
