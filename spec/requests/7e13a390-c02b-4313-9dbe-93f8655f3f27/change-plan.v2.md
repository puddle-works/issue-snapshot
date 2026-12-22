# Change plan: issue-snapshot, for another request

Request: Recipe wanted: https://github.com/puddle-works/puddlerouter/issues/44 - is this done? (version 2)

http://127.0.0.1:3002/requests/7e13a390-c02b-4313-9dbe-93f8655f3f27

issue-snapshot is already built. This request changes it; it does not replace it, and everything the app does for the requests before this one must keep working.

## What the request asks for

Problem: To find out whether a GitHub issue is done, I open it by hand and work out from its state, close reason, linked pull requests and closing commit whether the fix actually landed. An issue can be closed as not planned or as a duplicate, or still be open when its fix has already merged, so the state alone does not answer the question. Fixes now mostly go straight to main, so the commit that closed the issue is often the only sign of the fix.

Desired outcome: A new read-only method and recipe in @puddleworks/issue-snapshot that for one GitHub issue say whether it is done: its state and close reason, what closed it (a pull request, a commit, or a person by hand), each linked pull request with its state and merge commit, and a one-line verdict (done, closed without a fix, open with a merged fix, or not done). The recipe answers "https://github.com/puddle-works/puddlerouter/issues/44 - is this done?" without calling a model. The extension's existing method, recipe and snapshots stay as they are.

In scope:

- One issue in one GitHub repository the signed-in gh can read, named by its URL or by repo and number
- The issue's state, close reason (completed, not planned, duplicate) and close date
- What closed the issue: a pull request, a commit (with its id), or a person by hand
- Pull requests linked to the issue as closing it, each with its state, merged or not, and merge commit
- A verdict, the first that fits: closed without a fix (closed as not planned or as a duplicate, whatever is linked); done (closed as completed); open with a merged fix (open, and a linked pull request is merged); not done (any other open issue)
- A number that turns out to be a pull request: one line that says so, with its state and, when merged, its merge commit

Out of scope:

- Closing, reopening, commenting on or labelling the issue
- Filing new issues or closing superseded ones (#85)
- Waiting for or merging pull requests (#84)
- Searching many issues at once, such as the issues raised today (#19)
- Looking for commits that name an issue without having closed it: the open-issues answer of the same extension does that

Constraints:

- Read-only: it changes nothing on GitHub and nothing but its own swamp data
- Answered without calling any model
- Uses the GitHub access already set up on the machine; no token value is ever recorded in data, logs or answers

Assumptions:

- The gh CLI is installed and signed in with read access to the repositories asked about
- GitHub's closing references (closedByPullRequestsReferences) list the pull requests that fix an issue
- GitHub's closed event names the commit or pull request that closed an issue, and names neither when a person closed it by hand

## Acceptance criteria

- AC1: Asked "https://github.com/puddle-works/puddlerouter/issues/44 - is this done?", it answers the state and close reason of puddle-works/puddlerouter issue 44, what closed it, each linked pull request with its state and merge commit, and a one-line verdict
- AC2: Asked "https://github.com/puddle-works/puddleworks-capture/issues/89 - is this done?", it answers the same for that issue, which a commit closed, with that commit's id
- AC3: An issue closed as not planned or as a duplicate is reported as closed without a fix, not as done, even when a linked pull request is merged
- AC4: An open issue with a linked pull request that has merged is reported as open with a merged fix, naming the PR and merge commit
- AC5: When the issue has no linked pull requests, the answer says "No pull request is linked to this issue." after its state and what closed it. A closed-as-completed one is still done; when a person closed it by hand, the verdict adds that GitHub shows no commit or pull request for the fix
- AC6: An issue or repository that does not exist is reported as not found, not as an error trace
- AC7: It makes no change on GitHub
- AC8: A number that is a pull request is answered as one: that it is a pull request and not an issue, its state and, when merged, its merge commit
- AC9: The existing "open issues in OWNER/NAME" answer and its stored snapshots are unchanged

## Phrases to answer

- "https://github.com/puddle-works/puddlerouter/issues/44 - is this done?": Issue 44 in puddle-works/puddlerouter: its state and close reason, what closed it, each linked pull request with its state and merge commit, and whether it is done.
- "https://github.com/puddle-works/puddleworks-capture/issues/89 - is this done?": Issue 89 in puddle-works/puddleworks-capture: its state and close reason, the commit that closed it, each linked pull request with its state and merge commit, and whether it is done.

With nothing to show, the answer is: No pull request is linked to this issue.

## The app as it is

Purpose: For one GitHub repository, record its open issues with the pull requests and default-branch commits that name them as a snapshot, flag the ones a merged closing pull request has probably fixed, and answer what was opened and closed since the previous snapshot, read-only and without calling a model.

Out of scope today:

- Filing, closing, labelling or commenting on issues (#85)
- Several repositories in one run, or a whole owner (#100)
- Ranking issues by importance

## What it affects

- Agree with the user any change to the purpose, inputs, settings, output, out of scope or delivery in spec/app-spec.json; do not guess. Something this request puts in scope may be on the app's out-of-scope list today: agree taking it off.
- Write a test (or a manual check) for each acceptance criterion first. The reviewer maps them in spec/requests/7e13a390-c02b-4313-9dbe-93f8655f3f27/acceptance.json; the requests before this one keep their own maps.
- A phrase needs a recipe that answers it: a recipe workflow of its own for a new method, listed in the manifest, or a wider pattern on one that is there. Readiness checks this request's phrases, and its build result reports the recipes that answer them.
- Update the app's section of CLAUDE.md (purpose, inputs, settings, out of scope) and the README to match.
- Keep issue-snapshot.app-definition.json, at the repo's root, in step with the app's settings: it lists each one and whether it is secret, ships in the package (the manifest's additionalFiles), and readiness checks it against the type. An app built before app definitions has none: write it as docs/contracts/app-definition.md in the Factory says, and list it in additionalFiles.
- Bump the manifest's version.
- Change the finished code only where this request needs it; keep everything else as it is.
