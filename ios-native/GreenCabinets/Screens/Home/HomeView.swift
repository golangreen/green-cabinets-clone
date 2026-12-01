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
                    Group {
                        recentWork
                        materials
                        steps
                        pricing
                        buildings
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
            .navigationDestination(for: PanelRoute.self) { r in
                PanelDetailView(panel: r.panel).zoomDestination(r.zoomID, in: zoom)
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
                    Button { model.openPlans() } label: { ActionLabel(title: "Price my plans") }
                        .primaryActionStyle()
                    Button { model.tab = .work } label: { ActionLabel(title: "See our work") }
                        .secondaryActionStyle()
                }
                .padding(.top, Space.xs)
            }
            .page()
            .padding(.top, -64)
        }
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

    // MARK: Materials

    /// Our three main suppliers' favorites, side by side
    private var strip: [Panel] {
        let lists = Supplier.main.map(\.picks)
        return (0..<3).flatMap { i in lists.compactMap { $0.indices.contains(i * 2) ? $0[i * 2] : nil } }
    }

    private var materials: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            SectionHeader(eyebrow: "Materials", title: "Real panels, real samples.",
                          subtitle: "Mostly Tafisa, Shinnoki and Egger. Pick the ones you like and we bring them to your home.")
            ScrollView(.horizontal) {
                LazyHStack(alignment: .top, spacing: Space.m) {
                    ForEach(strip) { p in
                        NavigationLink(value: PanelRoute(panel: p, from: "home")) {
                            VStack(alignment: .leading, spacing: Space.xs) {
                                p.swatch(px: 330)
                                    .frame(width: 110, height: 110)
                                    .clipShape(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                                    .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous).strokeBorder(Brand.line))
                                    .zoomSource("home-\(p.id)", in: zoom)
                                Text(p.name).font(.footnote.weight(.semibold)).foregroundStyle(Brand.ivory).lineLimit(2, reservesSpace: true)
                                Text(p.brand).font(.caption).foregroundStyle(Brand.stone)
                            }
                            .frame(width: 110, alignment: .leading)
                        }
                        .buttonStyle(PressableStyle())
                        .accessibilityElement(children: .combine)
                    }
                }
            }
            .scrollIndicators(.hidden)
            .scrollClipDisabled()
            ActionRow {
                Button { model.tab = .materials } label: { ActionLabel(title: "Browse materials", systemImage: "swatchpalette") }
                    .secondaryActionStyle()
                Button { model.showColorMatch = true } label: { ActionLabel(title: "Match a color", systemImage: "eyedropper.halffull") }
                    .secondaryActionStyle()
            }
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
        let mine = feet >= 10 ? Content.tiers.first { $0.feet.contains(feet) } : nil
        return VStack(alignment: .leading, spacing: Space.l) {
            SectionHeader(eyebrow: "Pricing", title: "Real numbers, before the first visit.",
                          subtitle: "What NYC kitchens cost with us in 2026.")
            PriceCheck(feet: $feet)
            ForEach(Content.tiers) { t in
                let isMine = t.id == mine?.id
                VStack(alignment: .leading, spacing: Space.s) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(t.name).eyebrow()
                        Spacer()
                        Text(t.size).font(.footnote).foregroundStyle(Brand.stone)
                    }
                    Text(t.range).font(.display(32, relativeTo: .title)).foregroundStyle(Brand.ivory).monospacedDigit()
                    Text(t.note).secondaryText().fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .card()
                .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Brand.brass, lineWidth: isMine ? 1.5 : 0))
                .animation(Motion.snappy, value: isMine)
                .accessibilityElement(children: .combine)
                .accessibilityValue(isMine ? "Your size" : "")
            }
            HStack(spacing: Space.m) {
                ForEach(Content.rates, id: \.value) { r in FactView(value: r.value, label: r.label) }
            }
            .padding(.top, Space.xs)
        }
    }

    // MARK: Buildings

    private var buildings: some View {
        VStack(alignment: .leading, spacing: Space.l) {
            SectionHeader(eyebrow: "Install day", title: "Built for New York buildings.",
                          subtitle: "Most installs take 3 to 7 days. The building sets the schedule, so we plan around it.")
            VStack(spacing: 0) {
                ForEach(Content.buildings) { p in
                    HStack(alignment: .top, spacing: Space.l) {
                        Image(systemName: p.symbol)
                            .font(.title3)
                            .foregroundStyle(Brand.brass)
                            .frame(width: 32)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.title).font(.headline).foregroundStyle(Brand.ivory)
                            Text(p.text).secondaryText().fixedSize(horizontal: false, vertical: true)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.vertical, Space.m)
                    .accessibilityElement(children: .combine)
                    if p.id != Content.buildings.last?.id { Divider().overlay(Brand.line) }
                }
            }
            .card()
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
            Button { model.tab = .contact } label: { ActionLabel(title: "Send us a message", systemImage: "paperplane") }
                .primaryActionStyle()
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
