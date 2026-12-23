<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Creative Companion: before you change code

The owner doesn't write code and must be able to follow and undo every change.

- **Before you write:** read the file you're about to change and search for something that already does the job. Reuse it, or make it better inside this change. List other problems in the pull request instead of fixing them there, but tell the owner right away about anything that loses work, leaks data or breaks the live site.
- **One change, one new branch, one pull request.** Fill in `.github/pull_request_template.md` in plain words.
- **Prove it.** New behavior gets a test. A fix gets a test that fails without the fix. A change to looks or wording gets before and after pictures instead, with everything on the page opened. Never skip, loosen or delete a test to make it pass.
- **Take out what your change replaces:** the old code, its styles and its tests.
- **Comments say why it's there and what it connects to,** not what the line does. If a code file you touch doesn't open with one, add it: what it's for, what uses it and what it relies on. Change the comment when you change the code.
- **Keep the map true.** A new page, route folder or moved file goes in `docs/app-map.md` in the same change. How a part works goes in `docs/how-the-code-works.md`.
- **Run `npm run check:fast` and `npm test` before every push,** and `npm run check` before asking for a merge. Writing only: `npm run secrets` and the map test are enough. If a check fails, fix the cause. Limits live in `scripts/size-limits.json`: raise one only with a reason in the pull request.
- **When the live site is broken,** undo first (`docs/app-map.md`, "Undoing a change") and find the cause afterward. An undo can skip the size and unused-code checks, never the tests or the build.
- **Merging to `main` puts it on the live site.** Wait for the owner's yes.
