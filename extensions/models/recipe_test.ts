/**
 * Tests of the recipe's pattern and tag: what it answers, what it leaves
 * alone, and the repository it passes on.
 *
 * @module
 */
import { assertEquals, assertMatch } from "jsr:@std/assert@1.0.19";
import { parse } from "jsr:@std/yaml@1.0.10";

const file = new URL(
  "../../workflows/workflow-issue-snapshot-recipe.yaml",
  import.meta.url,
);
const tag = JSON.parse(
  (parse(await Deno.readTextFile(file)) as {
    tags: { puddlerouterRecipe: string };
  }).tags.puddlerouterRecipe,
);
// As the recipe engine compiles it: the whole turn, in any letter case.
const pattern = new RegExp(`^(?:${tag.pattern})$`, "i");
const repoIn = (text: string) => pattern.exec(text)?.[1] ?? null;

Deno.test("the recipe answers both agreed phrases, in any letter case", () => {
  for (
    const repo of [
      "puddle-works/puddleworks-factory",
      "puddle-works/puddlerouter",
    ]
  ) {
    assertEquals(repoIn(`open issues in ${repo}`), repo);
    assertEquals(repoIn(`Open Issues In ${repo}?`), repo);
  }
});

Deno.test("closing punctuation is never part of the repository", () => {
  for (const end of ["", ".", "...", "?", "!", " ?", "?!"]) {
    for (
      const repo of [
        "owner/repo",
        "owner/repo.js",
        "o/r",
        "owner/.github",
        "my-org/a_b",
        "a/b-1",
      ]
    ) {
      assertEquals(repoIn(`open issues in ${repo}${end}`), repo, repo + end);
    }
  }
});

Deno.test("other sentences are left alone", () => {
  for (
    const text of [
      "open issues",
      "open issues in widgets",
      "open issues in a/b/c",
      "open issues in a/b and c/d",
      "open issues already fixed in a/b",
      "open an issue in a/b",
      "list open issues in a/b",
      "open issues in a/b by age",
      "open issues in the a/b repo",
    ]
  ) assertEquals(repoIn(text), null, text);
});

Deno.test("the recipe shows the answer's text, and the agreed empty answer", () => {
  assertEquals(tag.each, { path: "items", line: "{text}" });
  assertEquals(tag.template, "{lines}");
  assertEquals(tag.empty, "No open issues.");
  assertEquals(tag.inputs, { repo: { capture: 1, as: "repo" } });
  assertMatch(tag.source.url, /9fda4a83-95ba-408a-a2cb-bbb999bcef8f$/);
  assertEquals(tag.source.version, 2);
});
