import SwiftUI

/// "Is this for a home or a business?" Home or Business. Sets the project type right away.
struct ProjectTypeChoice: View {
    let flow: PlanFlow

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            FieldLabel("Is this for a home or a business?")
            ChoiceGrid(question: "Is this for a home or a business?", options: [PlanChoice(value: ProjectKind.home, title: "Home"),
                                 PlanChoice(value: .business, title: "Business", hint: "Restaurant, office, shop, building")],
                       value: flow.spec.projectType) { flow.setProjectType($0) }
        }
    }
}

/// "What are we pricing?" Pick a kind of room; it is added with sensible sizes. On the typed path it first asks
/// if the project is for a home or a business.
struct AddRoomSheet: View {
    let session: PlansSession
    @Environment(\.dismiss) private var dismiss

    private let order: [AreaKind] = [.kitchen, .vanity, .closet, .builtin, .paneling, .bar]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.l) {
                    Text(session.askProjectInSheet ? "Two quick taps. You can add more rooms after." : "Pick one. You can add more rooms after.")
                        .secondaryText().fixedSize(horizontal: false, vertical: true)
                    if session.askProjectInSheet { ProjectTypeChoice(flow: session.flow) }
                    if session.askProjectInSheet { FieldLabel("Pick a room to start") }
                    VStack(spacing: Space.s) {
                        ForEach(order, id: \.self) { kind in
                            let w = session.kindWords(kind)
                            Button { session.addRoom(kind) } label: {
                                HStack(spacing: Space.m) {
                                    Image(systemName: planKindSymbol(kind))
                                        .font(.body.weight(.medium)).foregroundStyle(Brand.brass)
                                        .frame(width: 44, height: 44)
                                        .background(Brand.brass.opacity(0.12), in: Circle())
                                        .accessibilityHidden(true)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(w.one).font(.body.weight(.semibold)).foregroundStyle(Brand.ivory)
                                        Text(w.blurb).font(.footnote).foregroundStyle(Brand.stone)
                                            .fixedSize(horizontal: false, vertical: true)
                                    }
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Brand.stone)
                                        .accessibilityHidden(true)
                                }
                                .padding(Space.m)
                                .frame(minHeight: 72)
                                .background(Color.white.opacity(0.03), in: RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: Radius.chip + 4, style: .continuous).strokeBorder(Brand.line))
                            }
                            .buttonStyle(PressableStyle())
                        }
                    }
                }
                .padding(.top, Space.s)
                .padding(.bottom, Space.xl)
                .page()
            }
            .background(Brand.ink)
            .navigationTitle(session.addRoomTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
        .presentationDetents([.large])
    }
}
