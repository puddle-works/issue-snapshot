<!-- BEGIN swamp managed section - DO NOT EDIT -->
# Swamp

This repository is managed with [swamp](https://github.com/swamp-club/swamp).

## Rules

1. **Search before you build.** To use a behavior the repo already has, run it — `swamp behavior list <keyword> --json` shows its methods and arguments. When building new automation for AWS, APIs, or any external service: (a) search community extensions with `swamp extension search <query>` — prefer `@swamp/*` official extensions first, (b) search local/installed types with `swamp behavior type search <query>`, (c) if a community extension exists, install it with `swamp extension pull <package>` instead of building from scratch, (d) extend an existing type if it covers the domain but lacks the method you need, (e) only create a custom extension behavior in `extensions/models/` as a last resort. Use the `swamp` skill for guidance. The `command/shell` behavior is ONLY for ad-hoc one-off shell commands, NEVER for wrapping CLI tools or building integrations.
2. **Extend, don't be clever.** When a behavior covers the domain but lacks the method you need, extend it with `export const extension` — don't bypass it with shell scripts, CLI tools, or multi-step hacks. One method, one purpose. Use `swamp behavior type describe <type> --json` to check available methods.
3. **Use the data model.** Once data exists in a behavior (via `lookup`, `start`, `sync`, etc.), reference it with CEL expressions. Don't re-fetch data that's already available.
4. **CEL expressions everywhere.** Wire behaviors together with CEL expressions. Always prefer `data.latest("<name>", "<dataName>").attributes.<field>` over the deprecated `model.<name>.resource.<spec>.<instance>.attributes.<field>` pattern.
5. **Verify before destructive operations.** Always `swamp behavior get <name> --json` and verify resource IDs before running delete/stop/destroy methods.
6. **Prefer fan-out methods over loops.** When operating on multiple targets, use a single method that handles all targets internally (factory pattern) rather than looping N separate `swamp behavior run` calls against the same behavior. Multiple parallel calls against the same behavior contend on the per-behavior lock, causing timeouts. A single fan-out method acquires the lock once and produces all outputs in one execution. Check `swamp behavior type describe` for methods that accept filters or produce multiple outputs.
7. **Extension npm deps are bundled; pin them.** Swamp's bundler inlines all npm packages (except zod) into extension bundles at bundle time. When the extension has a `deno.json`, the `deno.lock` beside it decides which versions are bundled; otherwise the registry's current release does. Always pin explicit versions in `npm:` and `jsr:` import specifiers (e.g., `npm:lodash-es@4.17.21`) — `swamp extension push` warns on unpinned and range specifiers.
8. **Reports for reusable data pipelines.** When the task involves building a repeatable pipeline to transform, aggregate, or analyze behavior output (security reports, cost analysis, compliance checks, summaries), create a report extension. Use the `swamp` skill for guidance.
9. **"Workflow" means a swamp workflow.** In this repository the word "workflow" (and "create/run/execute/validate/debug workflow", "automate", "orchestrate", "automated/nightly job") refers to a swamp workflow — a declarative YAML DAG of behavior-method steps authored via `swamp workflow create`. Load and follow the `swamp` skill for these requests. Do NOT interpret these as a request to build an agent task list, spin up worktrees, or schedule a cron/remote agent. Only use those orchestration mechanisms when the user explicitly names one (e.g. "task list", "subagent", "worktree", "cron", "remote agent") or explicitly asks you to do the work yourself step by step rather than author a swamp workflow.
10. **Use swamp, don't bypass it.** Always work through swamp commands — don't go around them with raw shell tools. Use `swamp data query` to find data, not `grep`/`find` on `.swamp/` files. Use behavior methods to interact with resources, not `curl`/`aws`/`gcloud`/`kubectl` when a behavior type already wraps that API — check with `swamp behavior type search`. Learn a behavior's methods and arguments from `swamp behavior list <keyword> --json` or `swamp behavior type describe <type> --compact --json`; use `swamp help` for a flag you have not seen or when a command is rejected, not guesswork. Composing with swamp output is fine (e.g. piping `--json` through `jq`) — the anti-pattern is bypassing swamp entirely.
11. **Inspect reports after failures.** When a behavior method or workflow run fails, inspect its generated reports before retrying or changing definitions. Reports run even on failure and capture structured diagnostics — error messages, execution status, arguments, and data output pointers. Use `swamp report get @swamp/method-summary --model <model> --json` for method failures or `swamp report get @swamp/workflow-summary --workflow <workflow> --json` for workflow failures. Run `swamp help report get` to confirm current retrieval syntax.

## Skills

**IMPORTANT:** Always load swamp skills, even when in plan mode. The skills provide
essential context for working with this repository.

- `swamp` - Swamp CLI — behaviors, workflows, data, vaults, extensions, publishing, repos, reports, issues, and troubleshooting
- `swamp-getting-started` - Interactive onboarding for new swamp users

## Getting Started

If you were asked to read a task brief under `tasks/` (a file whose first
line is `<!-- swamp start brief v1 -->`), read that brief, then invoke the
`swamp-getting-started` skill and follow it from its brief entry point.

If the user is new to swamp or asks to get started, or a swamp command you
run shows this repository has no behaviors yet, invoke the
`swamp-getting-started` skill. It checks for existing behaviors itself and walks
new users through an interactive onboarding tutorial.

Otherwise, use the `swamp` skill to work with swamp behaviors.

## Commands

Use `swamp --help` to see available commands. For a machine-readable JSON
schema of the CLI (commands, options, arguments) intended for agent
consumption, run `swamp help [<command>...]` — e.g. `swamp help` returns
the full tree, and `swamp help behavior run` scopes to a subtree.

Behaviors (formerly models) are managed with `swamp behavior` — e.g.
`swamp behavior run <name> <method>` (or
`swamp behavior run @<type> <method> <name>` to run against a type
directly). Every `swamp model …` spelling remains supported.
<!-- END swamp managed section -->

## Puddle repo

This repo is a puddle made from `puddle-works/puddle-template` ([ADR-004][adr]).
It holds one puddle: one extension with one bounded purpose.

- `make test` runs every test in `extensions/models/`. One of them checks that
  each workflow is a `workflow-*.yaml` file with its own UUID `id`; swamp skips
  any other file without a word.
- `make contracts-check` and `make guardrails-check` run the shared checks from
  puddle-tooling. Every workflow in `workflows/` needs `maxReruns` and
  `maxWallClock` tags, and a workflow that reads another model's data with
  `data.latest` needs an entry in `contracts.ts`.
- `make publish VISIBILITY=private DRY_RUN=1` runs the publish dry run. Never
  push with `--yes`; `VISIBILITY` must equal `visibility:` in `manifest.yaml`.
- Review reports live in `swamp-extension-review/` and are committed with the
  version they review. `.claude/settings.json` asks before each adversarial
  review round starts, since a round costs a fresh agent: a build has two at
  most, publish included, as Factory's `round` counts them.
- `example.ts`, its test and `workflows/workflow-example.yaml` are
  placeholders. Replace them; do not extend them.
- A web UI is Preact rendered on the server, written with `h()` in `.ts`,
  because the swamp registry rejects `.tsx`. Capture's page works this way
  ([ADR-006][ui]).

[adr]: https://github.com/puddle-works/puddleworks-apps/blob/main/docs/adr/ADR-004-one-repo-per-puddle.md
[ui]: https://github.com/puddle-works/puddleworks-capture/blob/main/docs/adr/ADR-006-preact-on-the-server.md

<!-- BEGIN puddleworks-factory app section -->
# issue-snapshot

GitHub issue snapshot and fix status. Built by puddleworks-factory from the app spec `issue-snapshot`;
the specification below was agreed before it was handed over.

Spec: [where it was agreed](http://127.0.0.1:3002/requests/9fda4a83-95ba-408a-a2cb-bbb999bcef8f), version 2, hash `2a0680137a584d1e2af7c2a063b37cda24de344488d0cf88fcc454bc5e99f368`.

## Bounded purpose

For one GitHub repository, record its open issues with the pull requests and default-branch commits that name them as a snapshot, flag the ones a merged closing pull request has probably fixed, and answer what was opened and closed since the previous snapshot; and for one issue, say whether it is done, by its close reason, what closed it and its linked pull requests; read-only and without calling a model.

## Inputs (the run form)

- `repo` (string, required) — The GitHub repository to read, as owner/name, such as octocat/hello-world.

`status`, which has no run form, takes `repo` and `number` (integer, required), the issue's number.

## Settings (set once per model instance)

None.

## Output

One snapshot per run, kept in swamp data per repository as the one the next run compares with. For each open issue, oldest first, up to the 100 oldest: number, title, author, created and updated dates, age, labels and comment count; the pull requests that close or mention it, each with its state (open, merged or closed); and the commits on the default branch that name it, with how many and the latest one's id and date. An open issue with a merged closing pull request is marked as probably fixed by that pull request; a mention or a commit never marks it. The answer starts with the number of open issues, then the issues opened and closed since the previous snapshot with when that was, or that there is no earlier snapshot, then the issues; with more than 100 open it says how many are not listed. If the pull requests or commits of an issue could not be read in time, the answer says they were not checked rather than that there are none. With no open issues the answer is "No open issues.", followed by any closed since the previous snapshot. A repository that does not exist or cannot be read is reported as such, and nothing is recorded for it. The `status` method, for one issue given by repository and number, answers its state and close reason, what closed it (a pull request, a commit, a project's automation or a person by hand), each linked pull request with its state and merge commit, and a verdict: done, closed without a fix, open with a merged fix, or not done. A pull request's number is answered as one, and a number or repository that does not exist as not found. It keeps no title or text of the issue, and no snapshot.

## Out of scope

- Filing, closing, labelling or commenting on issues (#85)
- Several repositories in one run, or a whole owner (#100)
- Ranking issues by importance

Anything on this list, or anything beyond the purpose above, needs a new
spec. Do not add it here, and do not add permissions or secrets the
settings above do not name.

## How it is built

- `extensions/models/issue_snapshot.ts`: the method, the report and what is kept.
- `_lib/ask.ts` and `_lib/cli.ts`: every call to gh, within 7 seconds together. Queries and GETs
  only.
- `_lib/read.ts`: the list and the pull requests. `_lib/commits.ts`: the default branch's history.
- `_lib/changes.ts`: opened, closed and reopened, from GitHub's own dates. Never work them out
  from which issues are listed: an issue moves in and out of the oldest 100 without being opened
  or closed.
- `_lib/status.ts` and `_lib/status_answer.ts`: the `status` method. One query, which asks for no
  title, text or author. The verdict takes the close reason first, so an issue closed as not planned
  or as a duplicate is never done, whatever is merged. It keeps no snapshot and reads none.
- `_lib/answer.ts`: the text of `run`. `_lib/testing.ts`: the made-up GitHub the tests use.

## Recipe

These phrases were agreed for this app:

- "open issues in puddle-works/puddleworks-factory": puddle-works/puddleworks-factory's open issues, oldest first, with age, labels and comments, any that look already fixed, any named by commits on the default branch, and what changed since the last snapshot.
- "open issues in puddle-works/puddlerouter": The same for puddle-works/puddlerouter.

`workflows/workflow-issue-snapshot-recipe.yaml` sends them to `run`. Its answer is the item's
`text`, as one item, since the recipe engine cuts a list at 20 lines. Don't drop an example phrase
from its `pattern`.

A later request
([version 2](http://127.0.0.1:3002/requests/7e13a390-c02b-4313-9dbe-93f8655f3f27)) agreed these:

- "https://github.com/puddle-works/puddlerouter/issues/44 - is this done?"
- "https://github.com/puddle-works/puddleworks-capture/issues/89 - is this done?"

`workflows/workflow-issue-status-recipe.yaml` sends them to `status`. Its `empty` is never shown, as
there is always one item: the method writes the same sentence itself.

A recipe calls one method, and has 10 s to answer before the router gives up on it.

- If the entry point ends up with several steps, keep one method that does them
  all by calling the code directly, and point the recipe at it. Never start
  `swamp` on the same instance from a method: it waits on its own lock until it
  fails.
- If that takes too long, or a step belongs to another extension, add a method
  that answers from the latest stored result (`context.readResource`), starts
  nothing new, and says so when nothing has run yet. In the recipe workflow, set
  `methodName`, and `dataName`, `each` and `template` to fit it.
- If it needs free text, no recipe can call it: delete the file, take it out of
  the manifest's `workflows:` and remove the manifest's `puddlerouter-recipe` label.
  Readiness says so, and no example is reported.

The manifest has the `effects-read` label, as the method only reads: the recipe answers without
asking first.

Whoever installs it needs the model instance `issue-snapshot-model`.
A collective other than `@puddleworks` also needs an `allow:` entry in their
`puddlerouter.yaml`.

<!-- END puddleworks-factory app section -->
