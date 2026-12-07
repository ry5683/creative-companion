import type { Channel } from "@/lib/social/accounts";
import { BlogIcon } from "./icons";
import { BrandMark } from "./platformIcons";

/** A platform's official mark, or the blog's icon. */
export function ChannelMark({ channel, className = "h-4 w-4" }: { channel: Channel; className?: string }) {
  return channel === "blog" ? <BlogIcon className={className} /> : <BrandMark brand={channel} className={className} />;
}
