"use client";

import { useState, useSyncExternalStore } from "react";
import { IconCheck, IconShare } from "./icons";

const noop = () => () => {};
// Today's date in India; a string, so React sees a stable value within the day.
const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** "in 14 days" style countdown. Rendered only in the browser, so it is never stale in the static page. */
export function DaysAway({ date }: { date: string }) {
  const today = useSyncExternalStore(noop, todayIST, () => null);
  if (!today) return null;
  const days = Math.round((Date.parse(date.slice(0, 10)) - Date.parse(today)) / 86_400_000);
  if (days < 0) return null;
  const text = days === 0 ? "Today!" : days === 1 ? "Tomorrow" : `in ${days} days`;
  return (
    <span className="rounded-full bg-coral-500/20 px-2.5 py-0.5 text-xs font-bold text-coral-200 ring-1 ring-coral-400/30">
      {text}
    </span>
  );
}

export function ShareButton({ title, className = "" }: { title: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        const url = window.location.href;
        if (navigator.share) {
          try {
            await navigator.share({ title, url });
          } catch {
            /* user closed the share sheet */
          }
          return;
        }
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className={className}
    >
      {copied ? <IconCheck className="size-4 text-emerald-300" /> : <IconShare className="size-4" />}
      {copied ? "Link copied" : "Share"}
    </button>
  );
}
