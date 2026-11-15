"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, jsonRequest } from "@/lib/client";
import type { Project, ProjectSummary } from "@/lib/types";
import { Button, Hint, inputClass } from "./ui";

export function ProjectList() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ projects: ProjectSummary[] }>("/api/projects")
      .then((result) => {
        if (!cancelled) setProjects(result.projects);
      })
      .catch((cause: Error) => {
        if (!cancelled) setError(cause.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { project } = await api<{ project: Project }>("/api/projects", jsonRequest("POST", { name }));
      router.push(`/projects/${project.id}`);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <form onSubmit={create} className="rounded-xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
        <label htmlFor="project-name" className="mb-2 block text-lg font-semibold text-stone-900">
          Start a wedding project
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="project-name"
            className={inputClass}
            placeholder="For example: Maya and Jordan, October 2026"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
          />
          <Button type="submit" variant="primary" disabled={!name.trim() || busy} className="shrink-0">
            {busy ? "Creating…" : "Create project"}
          </Button>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          {error}
        </p>
      )}

      <div>
        <h2 className="mb-3 text-lg font-semibold text-stone-900">Your projects</h2>
        {projects === null && !error && <Hint>Loading projects…</Hint>}
        {projects?.length === 0 && <Hint>No projects yet. Create one above to begin.</Hint>}
        <ul className="space-y-2">
          {projects?.map((project) => (
            <li key={project.id}>
              <Link
                href={`/projects/${project.id}`}
                className="flex items-center justify-between rounded-lg border border-stone-200 bg-white px-4 py-3 hover:border-stone-400"
              >
                <span className="font-medium text-stone-900">{project.name}</span>
                <span className="text-sm text-stone-500">
                  {project.photoCount} {project.photoCount === 1 ? "photo" : "photos"} · updated{" "}
                  {new Date(project.updatedAt).toLocaleDateString()}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
