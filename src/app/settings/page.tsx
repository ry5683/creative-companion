import { PageMotion } from "@/components/PageMotion";
import { SettingsView } from "@/components/SettingsView";

/** Settings: the companion, your colors and look, your website, and your words. */
export default function SettingsPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <SettingsView />
      </main>
    </PageMotion>
  );
}
