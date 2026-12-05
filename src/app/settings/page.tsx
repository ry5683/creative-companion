import { PageMotion } from "@/components/PageMotion";
import { SettingsView } from "@/components/SettingsView";

export default function SettingsPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <SettingsView />
      </main>
    </PageMotion>
  );
}
