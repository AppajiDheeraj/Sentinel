"use client";

import { ArrowUp } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

export function Composer({ placeholder, onSend, disabled }: { placeholder: string; onSend: (text: string) => Promise<boolean>; disabled?: boolean }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [text]);
  const send = async () => {
    const v = text.trim();
    if (!v || disabled || sending) return;
    setSending(true);
    // Keep the draft if the server refuses it, so nothing typed is lost.
    if (await onSend(v)) setText("");
    setSending(false);
  };
  return (
    <div className="composer-dock">
      <div className="composer" aria-disabled={disabled || undefined}>
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-label="Message Sentinel"
          disabled={disabled}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button className="composer-send" type="button" aria-label="Send" onClick={() => void send()} disabled={!text.trim() || disabled || sending}>
          <ArrowUp size={17} strokeWidth={2.4} />
        </button>
      </div>
      <div className="composer-hint">
        Try <code>Plan this purchase</code> or <code>quote 0x… 10</code>. Sentinel proposes; your mandate contract decides.
      </div>
    </div>
  );
}
