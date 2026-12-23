"use client";

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useRef, useState } from "react";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import SiteNav from "./SiteNav";
import LaunchStatusStrip from "./home/LaunchStatusStrip";
import FeatureCards from "./home/FeatureCards";

type Screen = "intro" | "welcome" | "main";
const SCREENS: Screen[] = ["intro", "welcome", "main"];
const INTRO_MS = 3200;
const INTRO_SEEN_KEY = "triage:intro-seen";

const isScreen = (v: string): v is Screen => (SCREENS as string[]).includes(v);

/**
 * The landing page: logo intro → welcome → main.
 * Same markup, classes and timing as the original static page.
 */
export default function Landing() {
  // null until mounted, like the static page before its script ran
  const [screen, setScreen] = useState<Screen | null>(null);
  const introTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((name: string, push: boolean) => {
    const next: Screen = isScreen(name) ? name : "welcome";
    clearTimeout(introTimer.current);
    setScreen(next);
    if (next === "intro") {
      introTimer.current = setTimeout(() => show("welcome", true), INTRO_MS);
    } else {
      try {
        sessionStorage.setItem(INTRO_SEEN_KEY, "1");
      } catch {
        /* storage unavailable: intro simply plays again next time */
      }
    }
    if (push && next !== "intro" && window.location.hash !== `#${next}`) {
      window.history.pushState(null, "", `#${next}`);
    }
  }, []);

  // First load: deep links go straight to their screen; otherwise play the
  // logo intro once per browser session.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    let seen = false;
    try {
      seen = sessionStorage.getItem(INTRO_SEEN_KEY) === "1";
    } catch {
      /* ignore */
    }
    show(hash || (seen ? "welcome" : "intro"), false);

    const onPop = () => show(window.location.hash.slice(1) || "welcome", false);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      clearTimeout(introTimer.current);
    };
  }, [show]);

  // Skip the intro with Enter, Space or Escape
  useEffect(() => {
    if (screen !== "intro") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
        e.preventDefault();
        show("welcome", true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [screen, show]);

  const screenProps = (id: Screen, className: string, label: string) => {
    const active = screen === id;
    return {
      id,
      className: `screen ${className}${active ? " is-active" : ""}`,
      "aria-label": label,
      "aria-hidden": active ? ("false" as const) : ("true" as const),
      inert: !active,
    };
  };

  return (
    <>
      {/* 1. LOGO INTRO */}
      <section {...screenProps("intro", "screen--intro", "TRIAGE")}>
        <div className="intro">
          <img className="intro__mark" src="/assets/img/triage-mark.png" alt="" />
          <img className="intro__wordmark" src="/assets/img/triage-wordmark.png" alt="TRIAGE" />
        </div>
        <button className="skip" type="button" onClick={() => show("welcome", true)}>
          Skip
        </button>
      </section>

      {/* 2. WELCOME / ENTRY */}
      <section {...screenProps("welcome", "screen--welcome", "Welcome")}>
        <div className="spotlight" aria-hidden="true" />
        <img className="corner-logo" src="/assets/img/triage-mark.png" alt="TRIAGE" />
        <div className="welcome">
          <h1 className="welcome__title">
            <img src="/assets/img/triage-wordmark.png" alt="TRIAGE" />
          </h1>
          <p className="welcome__tagline">Unified AI models in one key, smart routing built for developers</p>
          <button className="btn-enter" type="button" onClick={() => show("main", true)}>
            ENTER
          </button>
        </div>
        <div className="horizon" aria-hidden="true" />
      </section>

      {/* 3. MAIN */}
      <section {...screenProps("main", "screen--main", "Main")}>
        <SiteNav onHome={() => show("welcome", true)} />
        <main className="content hm">
          {PHASE2_TOKEN_ENABLED && <LaunchStatusStrip />}
          <FeatureCards />
        </main>
      </section>
    </>
  );
}
