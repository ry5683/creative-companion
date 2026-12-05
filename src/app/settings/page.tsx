import { PageMotion } from "@/components/PageMotion";
import { SettingsView } from "@/components/SettingsView";

export default function SettingsPage() {
  return (
    <PageMotion>
      <main className="mx-auto max-w-4xl px-4 py-6 sm:py-10">
        <SettingsView />
      </main>
    </PageMotion>
  );
}
