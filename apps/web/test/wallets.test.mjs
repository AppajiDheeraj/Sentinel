import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { discoverWallets, onAccountSwitch } from "../src/wallets.ts";

test("discovery lists announced wallets without connecting to the default", () => {
  const browser = new EventTarget();
  const request = () => assert.fail("Discovery must not request accounts");
  const phantom = { request, isPhantom: true, isMetaMask: true };
  const metamask = { request, isMetaMask: true };
  browser.ethereum = phantom;
  const announce = (name, provider) => browser.dispatchEvent(new CustomEvent("eip6963:announceProvider", {
    detail: { info: { name, uuid: name }, provider },
  }));
  browser.addEventListener("eip6963:requestProvider", () => {
    announce("Phantom", phantom);
    announce("MetaMask", metamask);
    announce("MetaMask", metamask);
  });
  let wallets;
  const stop = discoverWallets(browser, list => { wallets = list; });
  assert.deepEqual(wallets.map(w => w.name), ["Phantom", "MetaMask"]);
  assert.equal(wallets[1].provider, metamask);
  stop();
  announce("Late", { request });
  assert.equal(wallets.length, 2);
});

test("discovery supports empty browsers and legacy provider arrays", () => {
  const browser = new EventTarget();
  let wallets;
  discoverWallets(browser, list => { wallets = list; })();
  assert.deepEqual(wallets, []);
  browser.ethereum = { providers: [{ request() {}, isPhantom: true }, { request() {}, isMetaMask: true }] };
  discoverWallets(browser, list => { wallets = list; })();
  assert.deepEqual(wallets.map(w => w.name), ["Phantom", "MetaMask"]);
});

test("only a switch to another account ends the session", () => {
  const provider = new EventEmitter();
  let switches = 0;
  const stop = onAccountSwitch(provider, "0xABC", () => { switches++; });
  // Wallets send these while changing network, dropping a connection, or locking.
  provider.emit("disconnect", { code: 1013 });
  provider.emit("accountsChanged", []);
  provider.emit("accountsChanged", ["0xabc"]);
  assert.equal(switches, 0);
  provider.emit("accountsChanged", ["0xdef"]);
  assert.equal(switches, 1);
  stop();
  provider.emit("accountsChanged", ["0xdef"]);
  assert.equal(switches, 1);
});
