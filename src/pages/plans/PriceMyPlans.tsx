// /price-my-plans: upload plans (or type sizes), pick materials, see it in
// 3D with a price range, send it for a final price.
import { Helmet } from "react-helmet-async";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import Seo from "@/components/Seo";
import { PlanFlow } from "@/components/plans/PlanFlow";
import { PRIVACY_WORDS, PRIVACY_WORDS_NO_AI } from "@/components/plans/describe";
import { useReading } from "@/components/plans/reading";
import { usePlanFlow } from "@/lib/plans/store";
import { cn } from "@/lib/utils";
import { PAY_WORDS } from "@plans/paywall.ts";

const PATH = "/price-my-plans";

const STEPS = [
  { t: "Add your plans", d: "Upload a PDF or a photo of your plans. No plans? Type a few sizes." },
  { t: "Pick your materials", d: "Doors, finish, countertop and handles. See it in 3D with a price that updates as you go." },
  { t: "Get your final price", d: "We check every size by hand and send your final price within 1 business day." },
];

export const FAQS = [
  { q: "Is it free?", a: "Yes. Pricing your plans is free, with no obligation." },
  {
    q: "What plans can I upload?",
    a: "PDF, JPG or PNG. An architect's set, a designer's drawings, a sketch on paper or a photo of a plan all work. Big sets are fine.",
  },
  {
    q: "Who sees my plans?",
    a: "Your plans are private. When our plan reader is on, Google's AI reads them to find the cabinets. When we make a photo look of your room, Google's AI makes it from your 3D view. Only Green Cabinets sees your plans and details, and we use them only to price your project.",
  },
  {
    q: "Is the price on screen final?",
    a: "It is a range built from our real prices. We check every size and material by hand and send your final price within 1 business day.",
  },
  {
    q: "Is it free?",
    a: PAY_WORDS.faq,
  },
  {
    q: "What does the price include?",
    a: "Design and drawings, building your cabinets, delivery and installation (or delivery only, if you have your own installer). Countertops are included when you pick one. Not included: appliances, sinks and faucets, plumbing, electrical and permits.",
  },
  { q: "What can I price here?", a: "Kitchens, bathroom vanities, closets, wall paneling, built-ins like bookcases and media walls, and bars." },
];

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
};

export default function PriceMyPlans() {
  const step = usePlanFlow((s) => s.step);
  const start = step === "plans";
  // Promise automatic reading only once the reader says it is on (it can be switched off).
  const reading = useReading((s) => s.readerOn && s.readerKnown);
  return (
    <>
      <Seo
        title="Get a Price From Your Plans | Custom Cabinets NYC"
        description="Upload your plans or type a few sizes. Pick doors, finish, countertop and handles, see your kitchen, vanity or closet in 3D, and get a price range in minutes. Final price within 1 business day."
        path={PATH}
      />
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
      </Helmet>

      <div className="flex min-h-screen flex-col bg-ink">
        <Header />
        <main id="main" tabIndex={-1} className="flex-1 overflow-x-clip pb-16 pt-24 md:pt-32">
          <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6">
            <header className={cn("mx-auto", start ? "mb-9 max-w-3xl sm:mb-12" : "mb-6")}>
              <p className="lux-eyebrow mb-4">Price my plans</p>
              <h1 className={cn("lux-display text-ivory", start ? "text-[clamp(2.6rem,7vw,4.4rem)]" : "text-[1.45rem] sm:text-[1.7rem]")}>
                Get a price from your plans
              </h1>
              {start && (
                <p className="lux-body mt-5 text-[1.05rem] text-ivory/80 sm:text-lg">
                  {reading
                    ? "Add your plans and we find every cabinet, vanity, closet and built-in on them. "
                    : "Add your plans and tell us what you want built: kitchens, vanities, closets and built-ins. "}
                  Pick your materials, see your room in 3D, and watch the price as you choose.
                </p>
              )}
            </header>

            <section aria-label="Price my plans" className={cn("mx-auto", step === "materials" || step === "design" ? "max-w-[1200px]" : "max-w-3xl")}>
              <PlanFlow />
            </section>

            {start && (
              <>
                <section aria-labelledby="pmp-how" className="mx-auto mt-20 max-w-3xl border-t border-white/10 pt-12">
                  <h2 id="pmp-how" className="font-lux text-[2rem] text-ivory sm:text-[2.4rem]">
                    How it works
                  </h2>
                  <p className="mt-3 font-display text-[1rem] leading-relaxed text-ivory/70">
                    It is free and takes a few minutes. {reading ? PRIVACY_WORDS : PRIVACY_WORDS_NO_AI}
                  </p>
                  <ol className="mt-7 grid gap-6 sm:grid-cols-3">
                    {STEPS.map((s, i) => (
                      <li key={s.t}>
                        <span className="font-lux text-[2.2rem] leading-none text-brass">{i + 1}</span>
                        <h3 className="mt-2 font-display text-[1.02rem] font-medium text-ivory">{s.t}</h3>
                        <p className="mt-1.5 font-display text-[0.95rem] leading-relaxed text-ivory/70">{s.d}</p>
                      </li>
                    ))}
                  </ol>
                </section>

                <section aria-labelledby="pmp-faq" className="mx-auto mt-16 max-w-3xl">
                  <h2 id="pmp-faq" className="font-lux text-[2rem] text-ivory sm:text-[2.4rem]">
                    Questions
                  </h2>
                  <div className="mt-6 divide-y divide-white/10 border-y border-white/10">
                    {FAQS.map((f) => (
                      <details key={f.q} className="group py-1">
                        <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 font-display text-[1.02rem] text-ivory [&::-webkit-details-marker]:hidden">
                          {f.q}
                          <span aria-hidden="true" className="text-xl text-brass transition-transform duration-200 group-open:rotate-45">
                            +
                          </span>
                        </summary>
                        <p className="pb-5 font-display text-[0.97rem] leading-relaxed text-ivory/70">{f.a}</p>
                      </details>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        </main>
        <Footer />
      </div>
    </>
  );
}
