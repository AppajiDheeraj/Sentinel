import type { Metadata } from "next";
import { Footer } from "../../../landing/Footer";
import { Menu } from "../../../landing/Menu";
import { RobArena } from "../../../landing/RobArena";
import "../../../landing/rob.css";

export const metadata: Metadata = {
  title: "Rob Sentinel",
  description: "Talk an AI agent into a bad payment, then watch a smart contract refuse it. You can persuade an agent. You can't persuade a contract.",
};

export default function RobPage() {
  return (
    <>
      <Menu />
      <main>
        <RobArena />
      </main>
      <Footer />
    </>
  );
}
