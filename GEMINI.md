# Creative Companion Workspace Rules

## Verify Live Deployment After Pushing to `main`
- Whenever you push commits to `main`, **do not** report the task as complete until the production deployment on Vercel succeeds.
- Check deployment status via GitHub commit status (`gh api repos/ry5683/creative-companion/commits/<sha>/status`) until `state` reaches `"success"` (retrying after a timer if `"pending"`).
- If deployment fails (`"failure"` or `"error"`), diagnose the build/prerender issue (remember `cacheComponents: true` in `next.config.ts` requires `<Suspense>` around `usePathname()` / `useSearchParams()`), fix it, push again, and re-verify before reporting completion.
