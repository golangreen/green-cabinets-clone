/**
 * All site routes, shared by the browser app (App.tsx) and the build-time
 * pre-renderer (entry-server.tsx) so both always agree on what exists.
 */
import { lazyWithReload as lazy } from "@/lib/lazyWithReload";
import { Routes, Route, Navigate } from "react-router-dom";
// Lazy so the Supabase client (role checks) stays out of the marketing-page bundle.
const AdminRoute = lazy(() => import("@/components/auth/AdminRoute"));
import LegacyRedirect from "@/components/layout/LegacyRedirect";
import { isApp } from "@/lib/platform";

const Index = lazy(() => import("./pages/marketing/Index"));
const Landing = lazy(() => import("./pages/marketing/Landing"));
const About = lazy(() => import("./pages/marketing/About"));
const AuthorGolan = lazy(() => import("./pages/marketing/AuthorGolan"));
const Privacy = lazy(() => import("./pages/marketing/Privacy"));
const Services = lazy(() => import("./pages/marketing/Services"));
const GalleryPage = lazy(() => import("./pages/marketing/Gallery"));
const CaseStudies = lazy(() => import("./pages/marketing/CaseStudies"));
const CaseStudyDetail = lazy(() => import("./pages/marketing/CaseStudyDetail"));
const Blog = lazy(() => import("./pages/blog/Blog"));
const BlogArticle = lazy(() => import("./pages/blog/BlogArticle"));


const Auth = lazy(() => import("./pages/auth/Auth"));
const Designer = lazy(() => import("./pages/designer/Designer"));
const VanityDesignerEmbed = lazy(() => import("./pages/designer/VanityDesignerEmbed"));
const Estimator = lazy(() => import("./pages/estimator/Estimator"));
const RoomScan = lazy(() => import("./pages/scan/RoomScan"));
// App only: the native tools (AR cabinets, camera tape measure, drawing scanner)
const ArCabinets = lazy(() => import("./pages/app/ArCabinets"));
const Measure = lazy(() => import("./pages/app/Measure"));
const SendDrawings = lazy(() => import("./pages/app/SendDrawings"));
const EstimatorSavedQuotes = lazy(() => import("./pages/estimator/SavedQuotes"));
// Price my plans: the public flow, then private pages opened by secret link (noindex, never in the sitemap)
const PriceMyPlans = lazy(() => import("./pages/plans/PriceMyPlans"));
const PlanProposal = lazy(() => import("./pages/plans/Proposal"));
const PlanReview = lazy(() => import("./pages/plans/Review"));
const NotFound = lazy(() => import("./pages/system/NotFound"));

const PerformanceMonitor = lazy(() => import("./pages/admin/PerformanceMonitor"));
const NeighborhoodGalleryAdmin = lazy(() => import("./pages/admin/NeighborhoodGalleryAdmin"));
const SerpPreviewPage = lazy(() => import("./pages/admin/SerpPreviewPage"));
const GscIndexingPage = lazy(() => import("./pages/admin/GscIndexingPage"));
const SeoDashboard = lazy(() => import("./pages/admin/SeoDashboard"));
const CompatibilityRulesAdmin = lazy(() => import("./pages/admin/CompatibilityRulesAdmin"));
const EstimatorFailuresAdmin = lazy(() => import("./pages/admin/EstimatorFailuresAdmin"));

const Borough = lazy(() => import("./pages/locations/Borough"));

const WoodSpecies = lazy(() => import("./pages/wood/WoodSpecies"));
const WoodSpeciesDetail = lazy(() => import("./pages/wood/WoodSpeciesDetail"));
const FinishesColors = lazy(() => import("./pages/wood/FinishesColors"));

const KitchenRenovationBrooklyn = lazy(() => import("./pages/guides/KitchenRenovationBrooklyn"));
const KitchenRenovationManhattan = lazy(() => import("./pages/guides/KitchenRenovationManhattan"));
const KitchenCabinetsStatenIsland = lazy(() => import("./pages/guides/KitchenCabinetsStatenIsland"));
const CustomKitchenCabinetsQueens = lazy(() => import("./pages/guides/CustomKitchenCabinetsQueens"));
const CustomKitchenCabinetsBrooklyn = lazy(() => import("./pages/guides/CustomKitchenCabinetsBrooklyn"));
const CustomKitchenCabinetsManhattan = lazy(() => import("./pages/guides/CustomKitchenCabinetsManhattan"));
const BestWoodForKitchenCabinets = lazy(() => import("./pages/guides/BestWoodForKitchenCabinets"));
const CabinetWoodTypesAndCosts = lazy(() => import("./pages/guides/CabinetWoodTypesAndCosts"));
const NaturalWoodKitchenCabinets = lazy(() => import("./pages/guides/NaturalWoodKitchenCabinets"));
const DoubleSinkVanityGuide = lazy(() => import("./pages/guides/DoubleSinkVanityGuide"));
const FloatingBathroomVanity = lazy(() => import("./pages/guides/FloatingBathroomVanity"));
const SmallBathroomVanityIdeas = lazy(() => import("./pages/guides/SmallBathroomVanityIdeas"));
const ReachInClosetSystemsNYC = lazy(() => import("./pages/guides/ReachInClosetSystemsNYC"));
const CustomVsSemiCustomCabinets = lazy(() => import("./pages/guides/CustomVsSemiCustomCabinets"));
const ShakerVsSlimShakerCabinets = lazy(() => import("./pages/guides/ShakerVsSlimShakerCabinets"));
const WhiteOakVsWalnutCabinets = lazy(() => import("./pages/guides/WhiteOakVsWalnutCabinets"));
const LuxuryKitchenDesignNyc = lazy(() => import("./pages/guides/LuxuryKitchenDesignNyc"));


const AppRoutes = () => (
            <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/landing" element={<Landing />} />
            <Route path="/shop" element={<Navigate to="/" replace />} />
            <Route path="/auth" element={isApp() ? <Navigate to="/" replace /> : <Auth />} />
            <Route path="/designer" element={<VanityDesignerEmbed />} />
            <Route path="/room-designer" element={<Designer />} />
            <Route path="/estimator" element={<Estimator />} />
            <Route path="/scan" element={<RoomScan />} />
            <Route path="/ar" element={isApp() ? <ArCabinets /> : <Navigate to="/scan" replace />} />
            <Route path="/measure" element={isApp() ? <Measure /> : <Navigate to="/scan" replace />} />
            <Route path="/drawings" element={isApp() ? <SendDrawings /> : <Navigate to="/estimator" replace />} />
            <Route path="/estimator/quotes" element={isApp() ? <Navigate to="/estimator" replace /> : <EstimatorSavedQuotes />} />
            <Route path="/price-my-plans" element={<PriceMyPlans />} />
            <Route path="/price-my-plans/p/:id" element={<PlanProposal />} />
            <Route path="/price-my-plans/review/:id" element={<PlanReview />} />
            <Route path="/vanity-configurator" element={<Navigate to="/designer" replace />} />
            <Route path="/vanity-designer" element={<Navigate to="/designer" replace />} />
            <Route path="/product/:handle" element={<Navigate to="/" replace />} />
            <Route path="/performance" element={
              <AdminRoute>
                <PerformanceMonitor />
              </AdminRoute>
            } />
            <Route path="/admin/gallery" element={
              <AdminRoute>
                <NeighborhoodGalleryAdmin />
              </AdminRoute>
            } />
            <Route path="/admin/serp-preview" element={
              <AdminRoute>
                <SerpPreviewPage />
              </AdminRoute>
            } />
            <Route path="/admin/gsc-indexing" element={
              <AdminRoute>
                <GscIndexingPage />
              </AdminRoute>
            } />
            <Route path="/admin/seo" element={
              <AdminRoute>
                <SeoDashboard />
              </AdminRoute>
            } />
            <Route path="/admin/compatibility" element={
              <AdminRoute>
                <CompatibilityRulesAdmin />
              </AdminRoute>
            } />
            <Route path="/admin/estimator-failures" element={
              <AdminRoute>
                <EstimatorFailuresAdmin />
              </AdminRoute>
            } />
            {/* Legacy URL redirects → /custom-kitchen-cabinets-{slug} */}
            <Route path="/neighborhoods/:slug" element={<LegacyRedirect />} />
            <Route path="/neighborhood/:slug" element={<LegacyRedirect />} />
            <Route path="/borough/:slug" element={<LegacyRedirect />} />
            <Route path="/boroughs/:slug" element={<LegacyRedirect />} />
            <Route path="/custom-kitchen-cabinets/:slug" element={<LegacyRedirect />} />
            <Route path="/wood-species" element={<WoodSpecies />} />
            <Route path="/wood-species/:slug" element={<WoodSpeciesDetail />} />
            <Route path="/finishes-colors" element={<FinishesColors />} />
            <Route path="/gallery" element={<GalleryPage />} />
            <Route path="/kitchen-renovation-brooklyn" element={<KitchenRenovationBrooklyn />} />
            <Route path="/kitchen-renovation-manhattan" element={<KitchenRenovationManhattan />} />
            <Route path="/kitchen-cabinets-staten-island" element={<KitchenCabinetsStatenIsland />} />
            <Route path="/staten-island-kitchen-cabinets" element={<Navigate to="/kitchen-cabinets-staten-island" replace />} />
            <Route path="/custom-kitchen-cabinets-queens" element={<CustomKitchenCabinetsQueens />} />
            <Route path="/custom-kitchen-cabinets-brooklyn" element={<CustomKitchenCabinetsBrooklyn />} />
            <Route path="/custom-kitchen-cabinets-manhattan" element={<CustomKitchenCabinetsManhattan />} />

            <Route path="/custom-vs-semi-custom-cabinets" element={<CustomVsSemiCustomCabinets />} />
            <Route path="/shaker-vs-slim-shaker-cabinets" element={<ShakerVsSlimShakerCabinets />} />
            <Route path="/white-oak-vs-walnut-cabinets" element={<WhiteOakVsWalnutCabinets />} />
            <Route path="/luxury-kitchen-design-nyc" element={<LuxuryKitchenDesignNyc />} />
            <Route path="/about" element={<About />} />
            <Route path="/about/golan-achdary" element={<AuthorGolan />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/services" element={<Services />} />
            <Route path="/case-studies" element={<CaseStudies />} />
            <Route path="/case-studies/:slug" element={<CaseStudyDetail />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogArticle />} />
            <Route path="/blog/page/:page" element={<Blog />} />
            <Route path="/best-wood-for-kitchen-cabinets" element={<BestWoodForKitchenCabinets />} />
            <Route path="/cabinet-wood-types-and-costs" element={<CabinetWoodTypesAndCosts />} />
            <Route path="/natural-wood-kitchen-cabinets" element={<NaturalWoodKitchenCabinets />} />
            <Route path="/double-sink-vanity-guide" element={<DoubleSinkVanityGuide />} />
            <Route path="/floating-bathroom-vanity" element={<FloatingBathroomVanity />} />
            <Route path="/small-bathroom-vanity-ideas" element={<SmallBathroomVanityIdeas />} />
            <Route path="/reach-in-closet-systems-nyc" element={<ReachInClosetSystemsNYC />} />
            <Route path="/:boroughPath" element={<Borough />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
            </Routes>
);

export default AppRoutes;
