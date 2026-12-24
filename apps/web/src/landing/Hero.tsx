"use client";

import { getImageProps } from "next/image";
import { AsciiBackdrop } from "./AsciiBackdrop";
import { WalletSignIn } from "../dashboard/WalletSignIn";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AgentAvatar } from "../dashboard/Avatar";
import type { StateId } from "../dashboard/bloub/states";
import type { MascotId } from "../dashboard/crew";

const verbs = ["Shop", "Negotiate", "Pay"];
// Guardian sits in the middle and largest. `pull` closes the gap left by each silhouette inside its square.
const crew: { id: MascotId; size: number; pull: number }[] = [
  { id: "planner", size: 80, pull: 0 },
  { id: "scout", size: 92, pull: 35 },
  { id: "guardian", size: 116, pull: 34 },
  { id: "negotiator", size: 92, pull: 19 },
  { id: "verifier", size: 80, pull: 19 },
];

// Whoever does the work named in the pill reacts to it.
const acts: { id: MascotId; state: StateId }[] = [
  { id: "scout", state: "wide" },
  { id: "negotiator", state: "wink" },
  { id: "guardian", state: "swirl" },
];

const paper = "#000000";

const screen = {
  alt: "The Sentinel dashboard asking the owner to approve an 86 USDC quote from Circuit Depot, above the 80 USDC automatic limit.",
  priority: true,
};

/** Phones get the dashboard's own mobile layout instead of a shrunken desktop. */
function Screen() {
  const { props: desktop } = getImageProps({ ...screen, src: "/landing/dashboard.png", width: 2880, height: 1800, sizes: "960px" });
  const { props: phone } = getImageProps({ ...screen, src: "/landing/dashboard-mobile.png", width: 1170, height: 2700, sizes: "340px" });
  return (
    <picture>
      <source media="(max-width: 640px)" srcSet={phone.srcSet} sizes={phone.sizes} width={1170} height={2700} />
      <img {...desktop} alt={screen.alt} />
    </picture>
  );
}

export function Hero() {
  const [index, setIndex] = useState(0);
  const [moving, setMoving] = useState(false);
  const [width, setWidth] = useState<string>();
  const word = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setMoving(true);
    const timer = setInterval(() => setIndex((i) => (i + 1) % verbs.length), 2500);
    return () => clearInterval(timer);
  }, []);

  // The pill width is kept in em so it survives the fluid headline size.
  useEffect(() => {
    void document.fonts.ready.then(() => {
      const el = word.current;
      if (el) setWidth(`${el.offsetWidth / parseFloat(getComputedStyle(el).fontSize)}em`);
    });
  }, [index]);

  const act = moving ? acts[index] : undefined;
  const stateOf = (id: MascotId) => (act?.id === id ? act.state : undefined);

  return (
    <section className="hero">
      <AsciiBackdrop />
      <ul className="faces" aria-hidden="true">
        {crew.map(({ id, size, pull }, i) => (
          <li key={id} style={{ "--size": size, "--pull": pull, zIndex: 3 - Math.abs(i - 2) } as CSSProperties}>
            <AgentAvatar id={id} size={size} state={stateOf(id)} paper={paper} phase={i * 1.3} />
          </li>
        ))}
      </ul>

      <h1 aria-label="Where you and agents shop safely.">
        <span aria-hidden="true">
          Where you and
          <br />
          agents{" "}
          <span className="pill" data-verb={verbs[index].toLowerCase()}>
            <span className="pill-word" style={{ width }}>
              <span ref={word} key={index}>
                {verbs[index]}
              </span>
            </span>
          </span>{" "}
          <br className="mobile-break" />
          safely.
        </span>
      </h1>
      <p className="lede">Agents find offers and negotiate. Your mandate limits who gets paid, how much and until when.</p>
      <div className="hero-actions">
        <WalletSignIn className="button is-ink" />
        <a href="https://github.com/AppajiDheeraj/Sentinel/blob/main/contracts/SentinelMandate.sol" className="button is-tint">
          Read the contract
        </a>
      </div>

      <div className="showcase">
        <span className="doodle is-scout" aria-hidden="true">
          <AgentAvatar id="scout" size={76} paper={paper} />
        </span>
        <span className="doodle is-guardian" aria-hidden="true">
          <AgentAvatar id="guardian" size={76} paper={paper} />
        </span>
        <span className="doodle is-negotiator" aria-hidden="true">
          <AgentAvatar id="negotiator" size={76} paper={paper} />
          <b>1</b>
        </span>
        <span className="doodle is-verifier" aria-hidden="true">
          <AgentAvatar id="verifier" size={76} paper={paper} />
        </span>

        <figure className="window">
          <figcaption>
            <span className="dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            Sentinel dashboard · sample task
          </figcaption>
          <Screen />
        </figure>
      </div>
    </section>
  );
}
