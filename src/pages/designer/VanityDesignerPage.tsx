import { Helmet } from "react-helmet-async";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import VanityDesigner from "@/components/vanity/VanityDesigner";

const TITLE = "Custom Bathroom Vanity Designer NYC | Live Price";
const ABOUT = "Design a custom bathroom vanity in 3D: your size, real wood colors, and the price as you go. Built to the inch for Brooklyn, Manhattan, Queens and Staten Island.";

const FAQS = [
  {
    q: "How much does a custom bathroom vanity cost in NYC?",
    a: "The price on the screen is for the cabinet: the width times the price of the wood you pick. It changes as you design, so you see the number before you talk to us. The stone top, sink, faucet and installation are priced in your quote.",
  },
  {
    q: "Can you build a vanity to an exact size?",
    a: "Yes. Every vanity is built to your size. Bathrooms in older Brooklyn and Manhattan buildings are rarely square, so we measure yours before we build.",
  },
  {
    q: "Is the color on the screen the real color?",
    a: "The wood in the 3D picture is the maker's own photo of that panel. Every screen shows color a little differently, so we also bring real samples to you before you decide.",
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
    a: "Brooklyn, Manhattan, Queens and Staten Island, by appointment. We measure and install on site. There is no walk-in showroom.",
  },
  {
    q: "Do I have to pay or sign up to use the designer?",
    a: "No. It is free and there is no account. We ask for your name, email and borough only when you want the quote.",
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
        <link rel="preload" as="image" href="/finishes/vanity/first-phone.webp" media="(max-width: 559.98px), (max-width: 1023.98px) and (orientation: portrait), (max-width: 1023.98px) and (max-height: 480.98px)" />
        <link rel="preload" as="image" href="/finishes/vanity/first-book.webp" media="(min-width: 560px) and (max-width: 1023.98px) and (min-height: 481px) and (orientation: landscape)" />
        <link rel="preload" as="image" href="/finishes/vanity/first-wide.webp" media="(min-width: 1024px)" />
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
                Each vanity is designed by our team, measured in your bathroom, and installed on site in Brooklyn, Manhattan, Queens and Staten Island, by appointment.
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
            </div>
          </section>
        </main>
        <Footer />
      </div>
    </>
  );
}
