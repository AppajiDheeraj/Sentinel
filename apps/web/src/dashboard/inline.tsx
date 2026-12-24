import { Link2 } from "lucide-react";
import { Fragment, type ReactNode } from "react";

/** Tiny inline formatter: **bold**, `code` and bare https links. Enough for agent chat lines. */
export function Inline({ text }: { text: string }): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|https:\/\/[^\s)]*[^\s).,;:])/g);
  return parts.map((p, i) =>
    p.startsWith("**") ? (
      <strong key={i}>{p.slice(2, -2)}</strong>
    ) : p.startsWith("`") ? (
      <code key={i}>{p.slice(1, -1)}</code>
    ) : p.startsWith("https://") ? (
      <a key={i} className="inline-link" href={p} target="_blank" rel="noreferrer" title={p}>
        <Link2 size={13} aria-hidden />{linkLabel(p)}
      </a>
    ) : (
      <Fragment key={i}>{p}</Fragment>
    ),
  );
}

/** Long explorer URLs read as noise in chat; name the destination instead. */
function linkLabel(url: string): string {
  const { hostname, pathname } = new URL(url);
  if (hostname.endsWith("basescan.org")) return pathname.startsWith("/nft/") ? "View NFT" : "View on BaseScan";
  return hostname.replace(/^www\./, "");
}
