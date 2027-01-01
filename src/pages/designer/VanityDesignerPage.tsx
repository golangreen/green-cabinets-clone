import { POSTERS } from "@/components/vanity/posters";
import { Helmet } from "react-helmet-async";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import VanityDesigner from "@/components/vanity/VanityDesigner";
import { HANDLES, PUSH, RATES, dollars } from "@/lib/vanity/price";

const TITLE = "Custom Bathroom Vanity Designer NYC | Live Price";
const ABOUT = "Design a custom bathroom vanity in 3D: your size, wood look and real wood veneer, and the price as you go. Installed in NYC, delivered anywhere in the USA.";

const LOW = Math.min(...Object.values(RATES));
const HIGH = Math.max(...Object.values(RATES));

const FAQS = [
  {
    q: "How much does a custom bathroom vanity cost in NYC?",
    a: `The cabinet is ${dollars(LOW)} to ${dollars(HIGH)} an inch, by the panel you pick. A 24 inch cabinet starts at ${dollars(24 * LOW)}, 36 inches at ${dollars(36 * LOW)}, and 60 inches at ${dollars(60 * LOW)}. Stone, sink, faucet, delivery, installation, connecting the water and sales tax are not in that price. Your quote lists them.`,
  },
  {
    q: "Can you build a vanity to an exact size?",
    a: "Yes. Every vanity is built to your size. Bathrooms in older Brooklyn and Manhattan buildings are rarely square, so we check every size with you before we build.",
  },
  {
    q: "Is the color on the screen the real color?",
    a: "The wood in the 3D picture is the maker's own photo of that panel. Every screen shows color a little differently, so ask us for a real sample before you decide.",
  },
  {
    q: "Can I have two sinks?",
    a: "Yes, from 60 inches wide. New York City code asks for 30 inches between the middle of one sink and the middle of the next.",
  },
  {
    q: "What happens after I send my design?",
    a: "You get a copy by email with the picture, the sizes and the cabinet price. We check your size, price the stone and installation if you asked, and reply within 1 business day.",
  },
  {
    q: "Which areas do you serve?",
    a: "We measure and install in Brooklyn, Manhattan, Queens and Staten Island, by appointment. There is no walk-in showroom. Anywhere else in the USA, we build your vanity and deliver it.",
  },
  {
    q: "Do you deliver vanities outside New York City?",
    a: "Yes, anywhere in the USA. Pick \"Anywhere else in the USA\" and type your ZIP code when you get your quote, and you see the delivery price. We check every size with you before we build, and your own installer puts the vanity in.",
  },
  {
    q: "Do handles cost more?",
    a: `A vanity with no handles has a finger channel above each drawer, and that is in the price. Handles are ${dollars(Math.min(...Object.values(HANDLES)))} to ${dollars(Math.max(...Object.values(HANDLES)))} each, by color, and push to open is ${dollars(PUSH)} for each door or drawer. You see the price next to each choice.`,
  },
  {
    q: "How long does a custom vanity take?",
    a: "Most jobs take 4 to 6 weeks from approved drawings to install. Your quote has the dates for your vanity.",
  },
  {
    q: "Do you take out the old vanity?",
    a: "Tick \"Take out the old one\" when you ask for your quote, and we price it with the rest.",
  },
  {
    q: "My building asks for insurance papers. Do you have them?",
    a: "Yes. We send a certificate of insurance that names your building, its agent and the board, usually within 48 hours.",
  },
  {
    q: "Do I have to pay or sign up to use the designer?",
    a: "No. It is free and there is no account. We ask for your name, email and where the bathroom is only when you want the quote.",
  },
];

export default function VanityDesignerPage() {
  return (
    <>
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={ABOUT} />
        <link rel="canonical" href="https://greencabinetsny.com/designer" />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={ABOUT} />
        <meta property="og:url" content="https://greencabinetsny.com/designer" />
        <meta property="og:type" content="website" />
        <meta name="robots" content="index,follow" />
        {POSTERS.map((p) => (
          <link key={p.file} rel="preload" as="image" href={p.file} media={p.media} />
        ))}
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          })}
        </script>
      </Helmet>

      <div className="min-h-screen bg-ink">
        <Header />
        <main id="main" tabIndex={-1} className="pt-16 outline-none md:pt-20 book:!pt-0">
          <VanityDesigner />

          <section className="border-t border-white/10 bg-ink-2 px-4 py-16 md:px-6 md:py-24">
            <div className="mx-auto max-w-3xl">
              <h2 className="font-lux text-[2rem] leading-tight text-ivory md:text-[2.75rem]">Custom bathroom vanities in New York City</h2>
              <p className="mt-4 font-display text-base leading-relaxed text-ivory/80 md:text-lg">
                Pick a wood, a size and a style, and see your own vanity with its price. The colors are real panels from Tafisa, Shinnoki, Egger, AGT and Wilsonart. Every size in the designer is one we can build, from 18 to 96 inches wide, with one sink or two.
              </p>
              <p className="mt-4 font-display text-base leading-relaxed text-ivory/80 md:text-lg">
                Each vanity is designed by our team, measured in your bathroom, and installed on site in Brooklyn, Manhattan, Queens and Staten Island, by appointment. Anywhere else in the USA, we check the sizes with you, build it and deliver it.
              </p>

              <h2 className="mt-14 font-lux text-[1.75rem] leading-tight text-ivory md:text-[2.25rem]">Questions people ask</h2>
              <div className="mt-5 divide-y divide-white/10 border-y border-white/10">
                {FAQS.map((f) => (
                  <details key={f.q} className="group">
                    <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 py-3 font-display text-[1.05rem] font-medium text-ivory [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <span aria-hidden="true" className="text-2xl leading-none text-brass transition-transform group-open:rotate-45">
                        +
                      </span>
                    </summary>
                    <p className="pb-5 pr-8 font-display text-base leading-relaxed text-ivory/80">{f.a}</p>
                  </details>
                ))}
              </div>
              <button type="button" className="lux-btn mt-10" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}>
                Design my vanity
              </button>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    </>
  );
}
