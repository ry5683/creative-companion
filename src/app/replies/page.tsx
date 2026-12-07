import { PageMotion } from "@/components/PageMotion";
import { ReplyInbox } from "@/components/ReplyInbox";

/** Replies in your voice (Studio): comments and messages, each with a reply ready to send. */
export default function RepliesPage() {
  return (
    <PageMotion>
      <main className="cc-main">
        <ReplyInbox />
      </main>
    </PageMotion>
  );
}
