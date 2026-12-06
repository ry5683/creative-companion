import { Suspense } from "react";
import { PageMotion } from "@/components/PageMotion";
import { PostKitView } from "@/components/PostKitView";

type Props = { searchParams: Promise<{ k?: string; t?: string; project?: string; to?: string }> };

/**
 * The post kit, opened on a phone from the QR code on the computer. It needs
 * no sign-in: the link itself carries an expiring token for one shoot's kit,
 * and `to` names the app picked on the computer, which the kit opens on.
 */
export default function KitPage({ searchParams }: Props) {
  return (
    <PageMotion>
      <main className="cc-main">
        <div className="mx-auto w-full max-w-md rounded-[22px] border border-[var(--line)] bg-[var(--surface-color)] p-5 shadow-[0_30px_60px_-40px_rgb(0_0_0/0.5)] sm:p-6">
          <Suspense fallback={<p className="cc-sub">Opening your post kit…</p>}>
            <Kit searchParams={searchParams} />
          </Suspense>
        </div>
      </main>
    </PageMotion>
  );
}

async function Kit({ searchParams }: Props) {
  const { k, t, project, to } = await searchParams;
  return (
    <PostKitView
      k={k ?? null}
      t={t ?? null}
      project={project ?? null}
      to={to ?? null}
      storageUrl={(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}
    />
  );
}
