/** Triage's official accounts. Every social link on the site comes from here. */
export interface SocialConfig {
  x: string;
  xHandle: string;
  /** Full https:// addresses. While one is unset, nothing is shown for it. */
  telegram?: string;
  github?: string;
}

export const SOCIAL: SocialConfig = {
  x: "https://x.com/triage__1",
  xHandle: "@triage__1",
  github: "https://github.com/triageai-ink/TRIAGE",
};

export interface SocialLink {
  id: "x" | "telegram" | "github";
  /** The network's name, for screen readers. */
  network: string;
  label: string;
  url: string;
}

/** The links that are set, in the order they are shown. */
export function socialLinks({ x, xHandle, telegram, github }: SocialConfig = SOCIAL): SocialLink[] {
  const links: SocialLink[] = [{ id: "x", network: "X", label: xHandle, url: x }];
  if (telegram) links.push({ id: "telegram", network: "Telegram", label: "Telegram", url: telegram });
  if (github) links.push({ id: "github", network: "GitHub", label: "GitHub", url: github });
  return links;
}
