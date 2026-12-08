"use client";

import {
  MAX_LIMIT_NOTE,
  OK_TO_POST,
  OK_TO_POST_LABELS,
  POST_LIMITS,
  POST_LIMIT_LABELS,
  type OkToPost,
  type PostLimit,
} from "@/lib/okToPost";
import type { Project } from "@/lib/types";
import { Badge, Card, Hint, Seg, inputClass } from "./ui";
import type { WorkspaceActions } from "./Workspace";

/**
 * "OK to post?" on a shoot's Photos and notes: what the client agreed to.
 * Client said yes, Yes with limits (pick them, add a note), or Don't post.
 * What each choice does is in lib/okToPost.ts; this only asks and saves.
 */
export function OkToPostSection({ project, actions }: { project: Project; actions: WorkspaceActions }) {
  const said = project.okToPost;
  const limits = project.postLimits ?? [];

  function choose(value: OkToPost) {
    actions.edit({ okToPost: value }, (draft) => {
      draft.okToPost = value;
    });
  }

  function toggle(limit: PostLimit) {
    const next = POST_LIMITS.filter((l) => (l === limit ? !limits.includes(l) : limits.includes(l)));
    actions.edit({ postLimits: next }, (draft) => {
      draft.postLimits = next;
    });
  }

  return (
    <Card
      title="OK to post?"
      guide="ok-to-post"
      aside={said ? <Badge tone={said === "no" ? "yours" : "confirmed"}>{OK_TO_POST_LABELS[said]}</Badge> : <Badge tone="neutral">Not set</Badge>}
    >
      <Hint>What the client agreed to. I follow it in every draft, and a shoot set to Don&apos;t post is never posted, planned or brought back as a throwback.</Hint>
      <Seg<OkToPost>
        className="mt-3"
        label="OK to post?"
        value={said ?? ("" as OkToPost)}
        options={OK_TO_POST.map((k) => [k, OK_TO_POST_LABELS[k]])}
        onChange={choose}
      />
      {said === "limits" && (
        <fieldset className="cc-rise mt-3 space-y-2">
          <legend className="text-sm font-medium text-stone-800">What the client asked</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {POST_LIMITS.map((limit) => (
              <label key={limit} className="flex min-h-11 items-center gap-2 text-sm text-stone-800">
                <input type="checkbox" checked={limits.includes(limit)} onChange={() => toggle(limit)} />
                {POST_LIMIT_LABELS[limit]}
              </label>
            ))}
          </div>
          <label htmlFor="limit-note" className="block text-sm text-stone-700">
            Anything else? <span className="text-stone-600">(optional)</span>
          </label>
          <input
            id="limit-note"
            className={inputClass}
            value={project.postLimitNote ?? ""}
            maxLength={MAX_LIMIT_NOTE}
            placeholder="Only black and white, no photos from the ceremony..."
            onChange={(event) => {
              // Shown at once and saved shortly after, like the shoot's other fields.
              const text = event.target.value;
              actions.edit({ postLimitNote: text }, (draft) => {
                draft.postLimitNote = text;
              });
            }}
          />
          {(limits.includes("noKidsFaces") || limits.includes("noFaces")) && (
            <p className="cc-rise m-0 text-xs text-stone-600">
              I leave out photos where I can see a face, but I can miss one. Check the photos in each post before it goes out.
            </p>
          )}
        </fieldset>
      )}
      {said === "no" && (
        <p role="status" className="cc-rise mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Nothing from this shoot will be posted. Anything waiting on your calendar from it comes off.
        </p>
      )}
    </Card>
  );
}
