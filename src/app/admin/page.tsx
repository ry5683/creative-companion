import { AdminBoard } from "@/components/admin/AdminBoard";
import { PageMotion } from "@/components/PageMotion";

/** The founder's admin board (lib/admin). Anyone else gets "this page is for the founder". */
export default function AdminPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <AdminBoard />
      </main>
    </PageMotion>
  );
}
