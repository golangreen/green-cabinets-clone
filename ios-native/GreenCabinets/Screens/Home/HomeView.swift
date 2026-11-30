import SwiftUI

struct HomeView: View {
    @Environment(AppModel.self) private var model
    @Namespace private var zoom
    @State private var feet: Double = 16

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.section) {
                    hero
                    // Short on purpose: who we are, then the work, the price, the steps,
                    // the questions. Everything to do lives in My kitchen.
                    Group {
                        recentWork
                        pricing
                        steps
                        faq
                        contact
                    }
                    .page()
                }
                .padding(.bottom, Space.section)
            }
            .scrollIndicators(.hidden)
            .debugScroll()
            .ignoresSafeArea(edges: .top)
            .background(Brand.ink)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: WorkPhoto.self) { p in
                PhotoDetailView(photos: Array(Content.photos.prefix(8)), current: p.id)
                    .zoomDestination(p.id, in: zoom)
            }
        }
    }

    // MARK: Hero

    private var hero: some View {
        VStack(alignment: .leading, spacing: 0) {
            // The photo stays bright; only its lower edge melts into the page
            Color.clear
                .frame(height: 440)
                .frame(maxWidth: .infinity)
                .overlay { Image(Content.hero).resizable().scaledToFill() }
                .clipped()
                .overlay(alignment: .bottom) {
                    LinearGradient(colors: [Brand.ink.opacity(0), Brand.ink], startPoint: .top, endPoint: .bottom)
                        .frame(height: 170)
                }
                .overlay(alignment: .top) {
                    // Keeps the status bar legible over the photo
                    LinearGradient(colors: [Brand.ink.opacity(0.55), Brand.ink.opacity(0)], startPoint: .top, endPoint: .bottom)
                        .frame(height: 110)
                }
                // Pulling down past the top stretches the photo, like the system's own headers
                .visualEffect { content, proxy in
                    let y = proxy.frame(in: .scrollView).minY
                    return content.scaleEffect(y > 0 ? 1 + y / 440 : 1, anchor: .bottom)
                }
                .accessibilityElement()
                .accessibilityLabel("White oak kitchen with a marble waterfall island, built by Green Cabinets")
                .accessibilityAddTraits(.isImage)

            VStack(alignment: .leading, spacing: Space.l) {
                Text("Since 2009 · Designed in Bushwick").eyebrow()
                (Text("Most NYC kitchens were never designed for ")
                    + Text("stock cabinets.").font(.displayItalic(42)).foregroundColor(Brand.brass))
                    .heroTitle()
                    .fixedSize(horizontal: false, vertical: true)
                Text("Custom kitchens, vanities and closets for Brooklyn, Manhattan, Queens and Staten Island.")
                    .bodyText()
                    .fixedSize(horizontal: false, vertical: true)
                ActionRow {
                    Button { model.openKitchen() } label: {
                        ActionLabel(title: model.basket.isEmpty ? "Start my kitchen" : "Continue my kitchen")
                    }
                    .primaryActionStyle()
                    Button { model.tab = .work } label: { ActionLabel(title: "See our work") }
                        .secondaryActionStyle()
                }
                .padding(.top, Space.xs)
                Text(nextLine)
                    .font(.footnote)
                    .foregroundStyle(Brand.stone)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .page()
            .padding(.top, -64)
        }
    }

    /// Under the button: what My kitchen is, or the step that comes next
    private var nextLine: String {
        let b = model.basket
        if b.isEmpty { return "Three easy steps: your room, your colors, then send it to us. Free, nothing to sign up for." }
        let roomDone = b.room != nil || !b.items.isEmpty || !b.lengths.isEmpty
        return "Next: " + (!roomDone ? "show us your room." : b.picks.isEmpty ? "pick your colors." : "send it to us.")
    }

    // MARK: Work

    private var recentWork: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            HStack(alignment: .lastTextBaseline) {
                SectionHeader(eyebrow: "Our work", title: "Made for the room.")
                Button("See all") { model.tab = .work }
                    .font(.subheadline.weight(.semibold))
                    .frame(minHeight: 44)
            }
            ScrollView(.horizontal) {
                LazyHStack(alignment: .top, spacing: Space.m) {
                    ForEach(Content.photos.prefix(8)) { p in
                        NavigationLink(value: p) {
                            VStack(alignment: .leading, spacing: Space.s) {
                                PhotoView(name: p.id)
                                    .frame(width: 250, height: 310)
                                    .zoomSource(p.id, in: zoom)
                                Text(p.title)
                                    .font(.footnote)
                                    .foregroundStyle(Brand.stone)
                                    .lineLimit(2, reservesSpace: true)
                                    .frame(width: 250, alignment: .leading)
                            }
                        }
                        .buttonStyle(PressableStyle())
                        .workPhotoMenu(p, model: model)
                        .accessibilityLabel(p.title)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.viewAligned)
            .scrollIndicators(.hidden)
            .scrollClipDisabled()
        }
    }

    // MARK: How it works

    private var steps: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            SectionHeader(eyebrow: "How it works", title: "From a crooked wall to a finished kitchen.",
                          subtitle: "Most kitchens take 4 to 6 weeks from approved drawings to install.")
            ForEach(Array(Content.steps.enumerated()), id: \.element.id) { i, s in
                HStack(alignment: .top, spacing: Space.l) {
                    PhotoView(name: s.image, corner: Radius.chip)
                        .frame(width: 96, height: 96)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: Space.xs) {
                        Text("Step \(i + 1)").eyebrow()
                        Text(s.title).cardTitle()
                        Text(s.text).secondaryText().fixedSize(horizontal: false, vertical: true)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    // MARK: Pricing

    private var pricing: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            SectionHeader(eyebrow: "Pricing", title: "What a kitchen costs.",
                          subtitle: "Real 2026 numbers for New York. My kitchen gives you a price for your own walls.")
            PriceCheck(feet: $feet)
        }
    }

    // MARK: FAQ

    private var faq: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            SectionHeader(eyebrow: "Questions", title: "What people ask first.")
            VStack(spacing: 0) {
                ForEach(Content.faqs) { f in
                    DisclosureGroup {
                        Text(f.answer).secondaryText()
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.bottom, Space.m)
                    } label: {
                        Text(f.question).font(.headline).foregroundStyle(Brand.ivory)
                            .multilineTextAlignment(.leading)
                            .frame(minHeight: 44, alignment: .leading)
                    }
                    .tint(Brand.brass)
                    if f.id != Content.faqs.last?.id { Divider().overlay(Brand.line) }
                }
            }
            .card(padding: Space.l)
        }
    }

    // MARK: Contact

    private var contact: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            SectionHeader(eyebrow: "By appointment", title: "We bring the samples to you.",
                          subtitle: "In Brooklyn, Manhattan, Queens and Staten Island. Tell us about the room and we'll book a free visit at your home.")
            ActionRow {
                Button { model.textUs() } label: { ActionLabel(title: "Text us", systemImage: "message") }
                    .secondaryActionStyle()
                Button { EmailUs.open() } label: { ActionLabel(title: "Email us", systemImage: "envelope") }
                    .secondaryActionStyle()
            }
        }
    }
}

// MARK: - Price check

/// Slide to the length of your cabinets and see what kitchens that size cost
/// with us, straight from the published 2026 ranges.
struct PriceCheck: View {
    @Binding var feet: Double

    var body: some View {
        let tier = feet >= 10 ? Content.tiers.first { $0.feet.contains(feet) } : nil
        let perFoot = Int((feet * 350 / 50).rounded()) * 50
        VStack(alignment: .leading, spacing: Space.m) {
            Text("Try it: how long are your cabinets?").font(.headline).foregroundStyle(Brand.ivory)
            HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                Text("\(Int(feet))").font(.display(48, relativeTo: .largeTitle)).foregroundStyle(Brand.ivory)
                    .contentTransition(.numericText(value: feet))
                    .animation(Motion.snappy, value: feet)
                Text("feet of cabinets").secondaryText()
            }
            Slider(value: $feet, in: 6...40, step: 1) {
                Text("Feet of cabinets")
            } minimumValueLabel: {
                Text("6").font(.footnote).foregroundStyle(Brand.stone)
            } maximumValueLabel: {
                Text("40").font(.footnote).foregroundStyle(Brand.stone)
            }
            .tint(Brand.brass)
            .accessibilityValue("\(Int(feet)) feet")
            Text(tier.map { "\($0.name): \($0.range)" } ?? "About $\(perFoot.formatted()) at $350 a foot")
                .font(.headline)
                .foregroundStyle(Brand.brass)
                .contentTransition(.numericText())
                .animation(Motion.snappy, value: tier?.id)
            Text("Add up the walls that get cabinets. We confirm every size when we visit.")
                .font(.footnote).foregroundStyle(Brand.stone)
                .fixedSize(horizontal: false, vertical: true)
        }
        .card()
        .sensoryFeedback(.selection, trigger: tier?.id)
    }
}
