"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { explore, product, repo, type NavLink } from "./links";

export function Menu() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.documentElement.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  const bigLinks = (links: NavLink[]) => (
    <ul className="links">
      {links.map(({ label, href, tag }) => (
        <li key={label}>
          <Link href={href} onClick={close}>
            <span className="underline">{label}</span>
            {tag && <span className="tag">{tag}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <header className="nav" data-open={open} data-scrolled={scrolled}>
      <div className="nav-backdrop" onClick={close} aria-hidden="true" />
      <nav className="bar" aria-label="Main">
        <div className="bar-top">
          <button
            ref={toggle}
            type="button"
            className="toggle"
            aria-expanded={open}
            aria-controls="menu-panel"
            onClick={() => setOpen(!open)}
          >
            <span className="burger" aria-hidden="true">
              <i />
              <i />
            </span>
            Menu
          </button>
          <Link href="/" className="logo" aria-label="Sentinel home" onClick={close}>
            <Image src="/sentinel-cloud.png" alt="" width={34} height={34} priority />
            <span>Sentinel</span>
          </Link>
          <div className="actions">
            <Link href="/wallet" className="button is-quiet">
              Wallet
            </Link>
            <Link href="/dashboard" className="button is-accent">
              Get Started
            </Link>
          </div>
        </div>

        <div className="panel" id="menu-panel" inert={!open}>
          <div className="panel-clip">
            <div className="panel-scroll">
              <div className="col is-boxed">
                <p className="eyebrow">Product</p>
                {bigLinks(product)}
                <div className="small-links">
                  <a href={repo}>GitHub</a>
                  <a href={`${repo}#run-locally`}>Run locally</a>
                </div>
              </div>
              <div className="col">
                <p className="eyebrow">Explore</p>
                {bigLinks(explore)}
              </div>
              <div className="col is-boxed feature">
                <p className="chips">
                  <span>Watch</span>
                  <span>Guardian</span>
                </p>
                <p className="feature-title">A payment gets refused</p>
                <div className="stack">
                  <div className="offer" />
                  <div className="offer" />
                  <div className="offer">
                    <Image src="/agents/vendor-3.svg" alt="" width={40} height={40} unoptimized />
                    <span>
                      Vendor 3
                      <small>0.60 USDC · refused</small>
                    </span>
                  </div>
                </div>
                <p className="scribble">Testnet only</p>
                <Link href="/dashboard" className="button is-light" onClick={close}>
                  See the demo
                </Link>
              </div>
              <div className="mobile-actions">
                <Link href="/wallet" className="button is-quiet">
                  Wallet
                </Link>
                <Link href="/dashboard" className="button is-accent">
                  Get Started
                </Link>
              </div>
            </div>
          </div>
        </div>
      </nav>
    </header>
  );
}
