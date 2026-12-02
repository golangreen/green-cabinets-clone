import SwiftUI

/// The price at the bottom of the builder: the range, or what to expect when it cannot be shown.
/// Never shows $0: with no price list at all it says it needs the internet.
struct PriceBar: View {
    let session: PlansSession

    static func money(_ v: Double) -> String {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = "USD"
        f.locale = Locale(identifier: "en_US")
        f.maximumFractionDigits = 0
        return f.string(from: NSNumber(value: v.rounded())) ?? "$\(Int(v.rounded()))"
    }

    static func range(_ r: PriceRange) -> String { "\(money(r.low)) to \(money(r.high))" }

    var body: some View {
        if session.priceState != .none {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).font(.caption.weight(.semibold)).tracking(1.2).textCase(.uppercase).foregroundStyle(Brand.stone)
                content
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Space.gutter)
            .padding(.vertical, Space.m)
            .frame(maxWidth: .infinity)
            .background(.bar)
            .overlay(alignment: .top) { Rectangle().fill(Brand.line).frame(height: 1) }
            .accessibilityElement(children: .combine)
        }
    }

    private var label: String {
        if case .range(let p) = session.priceState, p.handPriced != nil { return "Your price" }
        return "Your estimate"
    }

    @ViewBuilder private var content: some View {
        switch session.priceState {
        case .none:
            EmptyView()
        case .working:
            Text("Working out your price").font(.body).foregroundStyle(Brand.ivory.opacity(0.7))
        case .range(let p):
            if let hand = p.handPriced {
                Text("We price this project by hand").font(.display(24, relativeTo: .title3)).foregroundStyle(Brand.ivory)
                Text(hand.reason).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
            } else {
                Text(Self.range(p.total)).font(.display(28, relativeTo: .title2)).foregroundStyle(Brand.ivory)
                    .minimumScaleFactor(0.7).lineLimit(1)
            }
        case .confirmByEmail:
            Text("We'll confirm the price by email").font(.body.weight(.medium)).foregroundStyle(Brand.ivory)
                .fixedSize(horizontal: false, vertical: true)
        case .needsInternet:
            Button { session.retryPrice() } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text("The price needs an internet connection").font(.body.weight(.medium)).foregroundStyle(Brand.ivory)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Tap to try again").font(.footnote).foregroundStyle(Brand.stone)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }
}
