"use client";

import { useState } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { Project } from "@/lib/types";
import { Button, Card, Hint, inputClass } from "./ui";
import { VoiceNote } from "./VoiceNote";
import type { WorkspaceActions } from "./Workspace";

/**
 * The companion asks one question at a time about something the photos
 * cannot show. The answer, typed or spoken and corrected, becomes a
 * confirmed detail about that photo. Skipping is always fine.
 */
export function QuestionPanel({ project, actions }: { project: Project; actions: WorkspaceActions }) {
  const [answer, setAnswer] = useState("");
  const [source, setSource] = useState<"manual" | "voice">("manual");
  const questions = project.questions ?? [];
  const open = questions.find((q) => !q.answer && !q.dismissed);
  const answered = questions.filter((q) => q.answer);
  const photoIndex = open ? project.photos.findIndex((p) => p.id === open.photoId) : -1;
  const busy = actions.busy !== null;

  const send = (body: Record<string, unknown>) =>
    actions.run("question", () =>
      api<{ project: Project }>(`/api/projects/${project.id}/questions/${open!.id}`, jsonRequest("PATCH", body)),
    );

  return (
    <Card title="Questions from the companion">
      {!open ? (
        <>
          <Hint>
            Optional. The companion looks at your photos and notes and asks one thing they cannot show, such as who
            someone is. Your answer is saved as a confirmed detail. Nothing is guessed if you skip it.
          </Hint>
          <div className="mt-3">
            <Button
              disabled={busy || project.photos.length === 0}
              onClick={() =>
                actions.run("question", () =>
                  api<{ project: Project }>(`/api/projects/${project.id}/questions`, jsonRequest("POST", {})),
                )
              }
            >
              {actions.busy === "question" ? "Looking…" : answered.length ? "Ask me another question" : "Ask me a question"}
            </Button>
            {project.photos.length === 0 && <span className="ml-2 text-sm text-stone-500">Add photos first.</span>}
          </div>
        </>
      ) : (
        <div className="cc-rise space-y-3">
          <div className="flex gap-3">
            {photoIndex >= 0 && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/projects/${project.id}/photos/${open.photoId}`}
                alt={`Photo ${photoIndex + 1}`}
                className="h-24 w-24 shrink-0 rounded-xs object-cover"
              />
            )}
            <div>
              {photoIndex >= 0 && <p className="text-xs font-medium text-stone-500">About photo {photoIndex + 1}</p>}
              <p className="font-medium text-stone-900">{open.question}</p>
              {open.why && <p className="mt-1 text-sm text-stone-600">Why it asks: {open.why}</p>}
              {open.provider === "mock" && <p className="mt-1 text-xs text-amber-800">Placeholder question.</p>}
            </div>
          </div>
          <textarea
            className={`${inputClass} min-h-16`}
            aria-label="Your answer"
            placeholder="A sentence or two is plenty."
            value={answer}
            maxLength={1000}
            onChange={(event) => {
              setAnswer(event.target.value);
              if (!event.target.value) setSource("manual");
            }}
          />
          <VoiceNote
            projectId={project.id}
            provider={actions.transcription}
            disabled={busy}
            cues={[]}
        intro="Answer out loud in a sentence or two."
            onSave={async (text) => {
              setAnswer(text);
              setSource("voice");
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={busy || !answer.trim()}
              onClick={async () => {
                await send({ answer, source });
                setAnswer("");
                setSource("manual");
              }}
            >
              Save answer as a fact
            </Button>
            <Button variant="quiet" disabled={busy} onClick={() => send({ dismiss: true })}>
              Skip this question
            </Button>
          </div>
        </div>
      )}
      {answered.length > 0 && (
        <details className="cc-rise mt-4 text-sm text-stone-700">
          <summary className="cursor-pointer font-medium">Answered ({answered.length})</summary>
          <ul className="mt-2 space-y-2">
            {answered.map((q) => (
              <li key={q.id}>
                <p className="text-stone-500">{q.question}</p>
                <p>{q.answer}</p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-stone-500">Answers are saved in Confirmed details above, where you can edit them.</p>
        </details>
      )}
    </Card>
  );
}
