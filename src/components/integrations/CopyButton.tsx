"use client";

import { useEffect, useRef, useState } from "react";

/** Writes to the clipboard, falling back to a hidden textarea where the API is blocked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

interface CopyButtonProps {
  text: string;
  /** What is being copied, for screen readers, e.g. "API key". */
  label?: string;
  /** What the button says once it has copied. */
  copiedText?: string;
  className?: string;
}

export default function CopyButton({ text, label = "code", copiedText = "Copied", className = "" }: CopyButtonProps) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = async () => {
    const ok = await copyText(text);
    setState(ok ? "copied" : "failed");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  };

  return (
    <button
      type="button"
      className={`ig-copy${state === "copied" ? " is-copied" : ""} ${className}`.trim()}
      onClick={onClick}
      aria-label={state === "idle" ? `Copy ${label}` : undefined}
    >
      <span aria-live="polite">{state === "copied" ? copiedText : state === "failed" ? "Copy failed" : "Copy"}</span>
    </button>
  );
}
