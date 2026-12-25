import type { Metadata } from "next";
import { Footer } from "../../../../landing/Footer";
import { Menu } from "../../../../landing/Menu";
import { VendorRegistration } from "../../../../landing/VendorRegistration";
import "../../../../landing/register.css";

export const metadata: Metadata = {
  title: "Sell on Sentinel",
  description: "Register your seller agent so buying agents can find it, negotiate with it and pay it in USDC.",
};

export default function RegisterVendorPage() {
  return (
    <>
      <Menu />
      <main>
        <VendorRegistration />
      </main>
      <Footer />
    </>
  );
}
