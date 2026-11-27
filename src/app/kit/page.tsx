import { Suspense } from "react";
import { PageMotion } from "@/components/PageMotion";
import { PostKitView } from "@/components/PostKitView";

type Props = { searchParams: Promise<{ k?: string; t?: string; project?: string }> };

/**
 * The post kit, opened on a phone from the QR code on the computer. It needs
 * no sign-in: the link itself carries an expiring token for one shoot's kit.
 */
export default function KitPage({ searchParams }: Props) {
  return (
    <PageMotion>
      <main className="mx-auto max-w-md px-4 py-6 sm:py-10">
        <div className="glass rounded-2xl p-5 sm:p-6">
          <Suspense fallback={<p className="text-sm text-stone-600">Opening your post kit…</p>}>
            <Kit searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
    </PageMotion>
  );
}

async function Kit({ searchParams }: Props) {
  const { k, t, project } = await searchParams;
  return (
    <PostKitView
      k={k ?? null}
      t={t ?? null}
      project={project ?? null}
      storageUrl={(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}
    />
  );
}
