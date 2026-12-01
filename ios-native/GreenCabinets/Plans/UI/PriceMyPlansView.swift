import SwiftUI

/// Placeholder for the Price my plans tab. Task 11 replaces it with the builder.
struct PriceMyPlansView: View {
    var body: some View {
        NavigationStack {
            Text("Price my plans")
                .heroTitle()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Brand.ink)
                .navigationTitle("Price my plans")
        }
    }
}
