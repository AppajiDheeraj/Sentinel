"use client";

import Link from "next/link";
import { useEffect, useRef, type CSSProperties } from "react";
import { explore, product, project, repo } from "./links";

const columns = [
  { title: "Product", links: product },
  { title: "Explore", links: explore },
  { title: "Project", links: project },
];
const letters = [..."SENTINEL"];

export function Footer() {
  const wordmark = useRef<HTMLDivElement>(null);

  // The letters start fanned out and settle as the page reaches its end, tied to scroll position.
  useEffect(() => {
    const el = wordmark.current;
    if (!el || !window.matchMedia("(min-width: 768px) and (prefers-reduced-motion: no-preference)").matches) return;
    const update = () => {
      const start = el.getBoundingClientRect().top + window.scrollY - window.innerHeight;
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const progress = Math.min(1, Math.max(0, (window.scrollY - start) / Math.max(1, end - start)));
      el.style.setProperty("--away", String(1 - progress));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const list = (links: typeof product) => (
    <ul>
      {links.map(({ label, href }) => (
        <li key={label}>
          <Link href={href}>{label}</Link>
        </li>
      ))}
    </ul>
  );

  return (
    <footer className="footer">
      <div className="footer-top">
        <div className="footer-pitch">
          <h2>Give your agents a budget, not your wallet.</h2>
          <p className="footer-note">your mandate has the last word</p>
          <div className="footer-actions">
            <Link href="/wallet" className="button is-ink is-round">
              Wallet
            </Link>
            <Link href="/dashboard" className="button is-coral">
              Get Started
            </Link>
            <a href={repo} className="square" aria-label="Sentinel on GitHub">
              <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.81.06 1.23.83 1.23.83.72 1.23 1.88.87 2.34.67.07-.52.28-.87.5-1.07-1.77-.2-3.64-.89-3.64-3.96 0-.87.31-1.59.83-2.15-.09-.2-.36-1.01.07-2.12 0 0 .68-.22 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.11.16 1.92.08 2.12.52.56.82 1.27.82 2.15 0 3.08-1.87 3.76-3.65 3.96.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0z" />
              </svg>
            </a>
          </div>
        </div>

        {columns.map(({ title, links }) => (
          <nav key={title} className="footer-col" aria-label={title}>
            <div className="is-wide">
              <h3>{title}</h3>
              {list(links)}
            </div>
            <details className="is-narrow">
              <summary>{title}</summary>
              {list(links)}
            </details>
          </nav>
        ))}
      </div>

      <div ref={wordmark} className="wordmark" role="img" aria-label="Sentinel">
        {letters.map((letter, i) => (
          <span key={i} aria-hidden="true" style={{ "--d": (i - 3.5) / 3.5 } as CSSProperties}>
            {letter}
          </span>
        ))}
      </div>

      <div className="footer-bottom">
        <p className="footer-chips">
          <span>Base Sepolia</span>
          <span>Test tokens only</span>
        </p>
        <p>© 2026 Sentinel</p>
        <p className="footer-chips is-violet">
          Built for <span>ChainShift</span>
        </p>
      </div>
    </footer>
  );
}
