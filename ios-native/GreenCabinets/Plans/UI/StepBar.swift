import SwiftUI

/// The five steps at the top of the builder. A step reached before is a button (back, and forward again after going
/// back); the one you are on is marked for VoiceOver too. Steps use `canJump`, and moves go through `goTo`.
struct StepBar: View {
    let flow: PlanFlow

    private static let labels: [FlowStep: String] = [.plans: "Plans", .check: "Check", .materials: "Materials", .design: "Your design", .send: "Send"]

    var body: some View {
        HStack(alignment: .top, spacing: Space.xs + 2) {
            ForEach(FlowStep.allCases, id: \.self) { s in
                let on = s == flow.step
                let jump = flow.canJump(s)
                let done = jump || (s.index < flow.step.index && flow.canReach(s))
                let label = Self.labels[s] ?? s.rawValue
                Button { flow.goTo(s) } label: {
                    VStack(alignment: .leading, spacing: Space.xs + 2) {
                        Capsule().fill(on ? Brand.brass : done ? Brand.brass.opacity(0.7) : Color.white.opacity(0.12)).frame(height: 4)
                        Text(label)
                            .font(.caption2.weight(on ? .semibold : .regular))
                            .foregroundStyle(on ? Brand.ivory : jump ? Brand.ivory.opacity(0.75) : Brand.ivory.opacity(0.4))
                            .lineLimit(2)
                            .minimumScaleFactor(0.8)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .topLeading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(!jump)
                .accessibilityLabel("Step \(s.index + 1): \(label)")
                .accessibilityValue(on ? "Current step" : jump ? (s.index < flow.step.index ? "Done, go back" : "Go to this step") : "Not yet")
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        // five labels across one row: they stop growing with the text at the largest sizes, never breaking mid-word
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .animation(Motion.snappy, value: flow.step)
    }
}
