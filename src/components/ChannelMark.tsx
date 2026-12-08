import type { Channel } from "@/lib/social/accounts";
import { BlogIcon } from "./icons";
import { BrandMark } from "./platformIcons";

/**
 * A platform's official mark, or our blog icon. size and tooSmall work as in
 * BrandMark: platform marks follow their brand's smallest-size rule.
 */
export function ChannelMark({
  channel,
  size = 16,
  tooSmall = "grow",
  className = "",
}: {
  channel: Channel;
  size?: number;
  tooSmall?: "grow" | "hide" | "word";
  className?: string;
}) {
  if (channel === "blog") {
    return (
      <span aria-hidden className={`inline-grid shrink-0 ${className}`} style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }}>
        <BlogIcon className="h-full w-full" />
      </span>
    );
  }
  return <BrandMark brand={channel} size={size} tooSmall={tooSmall} className={className} />;
}
