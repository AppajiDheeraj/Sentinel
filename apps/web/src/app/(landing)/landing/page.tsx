import { Bento } from "../../../landing/Bento";
import { Faq } from "../../../landing/Faq";
import { Footer } from "../../../landing/Footer";
import { Hero } from "../../../landing/Hero";
import { Menu } from "../../../landing/Menu";

export default function LandingPage() {
  return (
    <>
      <Menu />
      <main>
        <Hero />
        <Bento />
        <Faq />
      </main>
      <Footer />
    </>
  );
}
