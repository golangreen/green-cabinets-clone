import SwiftUI

// Price my plans: the small controls the room editors are made of. Each has a visible label and visible buttons
// (nothing depends on a gesture), 44 pt or bigger targets, and wraps instead of cutting words at big text sizes.

/// A question or field name above a control.
struct FieldLabel: View {
    let text: String
    var hint: String?

    init(_ text: String, hint: String? = nil) {
        self.text = text
        self.hint = hint
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(text).font(.subheadline.weight(.medium)).foregroundStyle(Brand.ivory)
                .fixedSize(horizontal: false, vertical: true)
            if let hint {
                Text(hint).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A round minus or plus.
struct RoundStepButton: View {
    let symbol: String
    let label: String
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.body.weight(.semibold))
                .foregroundStyle(enabled ? Brand.ivory : Brand.stone.opacity(0.5))
                .frame(width: 48, height: 48)
                .background(Brand.raised, in: Circle())
                .overlay(Circle().strokeBorder(Brand.line))
        }
        .buttonStyle(PressableStyle())
        .disabled(!enabled)
        .accessibilityLabel(label)
    }
}

/// One choice out of a few, as big tappable cards.
struct PlanChoice<V: Hashable>: Identifiable {
    var value: V
    var title: String
    var hint: String?
    var disabled = false
    var id: V { value }
}

struct ChoiceGrid<V: Hashable>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    /// The question these answers belong to, so VoiceOver says "Is there an island? Yes".
    var question: String?
    let options: [PlanChoice<V>]
    let value: V?
    var columns = 2
    var visual: ((V) -> AnyView)?
    let onChange: (V) -> Void

    var body: some View {
        let n = typeSize.isAccessibilitySize ? 1 : columns
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Space.s, alignment: .top), count: n), spacing: Space.s) {
            ForEach(options) { o in
                let on = o.value == value
                Button { onChange(o.value) } label: {
                    HStack(alignment: .center, spacing: Space.s) {
                        if let visual { visual(o.value) }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(o.title).font(.body.weight(.semibold)).foregroundStyle(Brand.ivory)
                                .fixedSize(horizontal: false, vertical: true)
                            if let hint = o.hint {
                                Text(hint).font(.footnote).foregroundStyle(Brand.stone).fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        Image(systemName: on ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(on ? Brand.brass : Brand.stone.opacity(0.6))
                            .accessibilityHidden(true)
                    }
                    .padding(.horizontal, Space.m)
                    .padding(.vertical, Space.m)
                    .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                    .background(on ? Brand.brass.opacity(0.14) : Color.white.opacity(0.03),
                                in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous)
                        .strokeBorder(on ? Brand.brass : Brand.line, lineWidth: on ? 1.5 : 1))
                    .opacity(o.disabled ? 0.4 : 1)
                }
                .buttonStyle(PressableStyle())
                .disabled(o.disabled)
                .accessibilityLabel(question.map { "\($0): \(o.title)" } ?? o.title)
                .accessibilityHint(o.hint ?? "")
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }
}

/// A question with Yes and No (or other words).
struct YesNoField: View {
    let label: String
    var hint: String?
    let value: Bool
    var yes = "Yes"
    var no = "No"
    let onChange: (Bool) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            FieldLabel(label, hint: hint)
            ChoiceGrid(question: label, options: [PlanChoice(value: true, title: yes), PlanChoice(value: false, title: no)], value: value, onChange: onChange)
        }
    }
}

/// A whole number with a visible label, minus and plus.
struct StepperField: View {
    let label: String
    let value: Int
    let range: ClosedRange<Int>
    var format: (Int) -> String = { String($0) }
    let onChange: (Int) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            FieldLabel(label)
            HStack(spacing: Space.m) {
                RoundStepButton(symbol: "minus", label: "Fewer: \(label)", enabled: value > range.lowerBound) {
                    onChange(max(range.lowerBound, value - 1))
                }
                Text(format(value))
                    .font(.title3.weight(.semibold)).foregroundStyle(Brand.ivory)
                    .frame(minWidth: 72)
                    .accessibilityLabel("\(label): \(format(value))")
                RoundStepButton(symbol: "plus", label: "More: \(label)", enabled: value < range.upperBound) {
                    onChange(min(range.upperBound, value + 1))
                }
                Spacer(minLength: 0)
            }
        }
    }
}

/// A length shown and typed in feet and inches, stored in inches. Minus and plus nudge it (6 in on a feet field,
/// 1 in on an inches field); "Measure" fills it from the camera measure.
struct LengthField: View {
    @Environment(AppModel.self) private var model
    let label: String
    let value: Double
    var unit = PlanLength.Unit.ft
    var min = 1.0
    var max = 1200.0
    var hint: String?
    var measurable = false
    let onChange: (Double) -> Void

    @State private var text = ""
    @State private var seeded = false
    @State private var measureNote: String?
    @FocusState private var focused: Bool

    private var parsed: Double? { PlanLength.parse(text, unit: unit) }
    private var bad: Bool { !text.trimmingCharacters(in: .whitespaces).isEmpty && (parsed == nil || parsed! < min || parsed! > max) }
    private var nudge: Double { unit == .ft ? 6 : 1 }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            FieldLabel(label)
            HStack(spacing: Space.s) {
                RoundStepButton(symbol: "minus", label: "Shorter: \(label)", enabled: (parsed ?? value) > min) { bump(-1) }
                TextField(unit == .ft ? "12 ft 6 in" : "36 in", text: $text)
                    .focused($focused)
                    .multilineTextAlignment(.center)
                    .font(.title3.weight(.medium))
                    .foregroundStyle(Brand.ivory)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .padding(.horizontal, Space.s)
                    .frame(minHeight: 48)
                    .background(Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous)
                        .strokeBorder(bad ? Brand.error : (focused ? Brand.brass : Brand.line), lineWidth: focused || bad ? 1.5 : 1))
                    .accessibilityLabel(label)
                    .onChange(of: text) { _, t in commit(t) }
                RoundStepButton(symbol: "plus", label: "Longer: \(label)", enabled: (parsed ?? value) < max) { bump(1) }
            }
            Text(echo)
                .font(.footnote)
                .foregroundStyle(bad ? Brand.error : Brand.stone)
                .frame(maxWidth: .infinity, alignment: .center)
                .frame(minHeight: 18)
                .fixedSize(horizontal: false, vertical: true)
            if measurable {
                Button { measure() } label: {
                    Label("Measure", systemImage: "ruler").font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity, minHeight: 28)
                }
                .secondaryActionStyle()
                .accessibilityHint("Opens the camera to measure this wall")
            }
        }
        .onAppear {
            if !seeded { text = PlanLength.fieldText(value, unit: unit); seeded = true }
        }
        .onChange(of: value) { _, v in
            if !focused { text = PlanLength.fieldText(v, unit: unit) }
        }
        .onChange(of: focused) { _, now in
            if !now, !bad, let p = parsed { text = PlanLength.fieldText(p, unit: unit) }
        }
    }

    private var echo: String {
        if let measureNote { return measureNote }
        if bad {
            if let p = parsed, p > max { return "That looks too big. Try a size up to \(PlanLength.format(max))." }
            return "Try a size like \(unit == .ft ? "12 ft 6 in" : "36 in")"
        }
        if focused, let p = parsed { return "We read that as \(PlanLength.format(p))" }
        return hint ?? ""
    }

    private func commit(_ t: String) {
        measureNote = nil
        if let v = PlanLength.parse(t, unit: unit), v >= min, v <= max, abs(v - value) > 0.0001 { onChange(v) }
    }

    private func bump(_ dir: Double) {
        let base = parsed ?? value
        let stepped = ((base + dir * nudge) / nudge).rounded() * nudge
        let next = Swift.min(max, Swift.max(min, stepped == 0 ? base + dir * nudge : stepped))
        text = PlanLength.fieldText(next, unit: unit)
        onChange(next)
    }

    private func measure() {
        guard Tools.arSupported else {
            measureNote = "Measuring needs the camera on your phone. Type the size here instead."
            return
        }
        Tools.openMeasure(unit: model.unit) { meters, _ in
            guard let m = meters.first, m > 0 else { return }
            let inches = PlanLength.inches(fromMeters: m)
            let clamped = Swift.min(max, Swift.max(min, inches))
            text = PlanLength.fieldText(clamped, unit: unit)
            measureNote = clamped != inches ? "We kept it between \(PlanLength.format(min)) and \(PlanLength.format(max))." : nil
            onChange(clamped)
        }
    }
}

/// A calm note in a brass outline ("Please check this size.").
struct CheckNote: View {
    let lead: String
    var rest = ""

    var body: some View {
        (Text(lead).fontWeight(.semibold).foregroundStyle(Brand.brass) + Text(rest.isEmpty ? "" : " " + rest).foregroundStyle(Brand.ivory))
            .font(.subheadline)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(Space.m)
            .background(Brand.brass.opacity(0.08), in: RoundedRectangle(cornerRadius: Radius.chip, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radius.chip, style: .continuous).strokeBorder(Brand.brass.opacity(0.4)))
    }
}

/// The icon for a room kind (the website's KIND_ICONS).
func planKindSymbol(_ kind: AreaKind) -> String {
    switch kind {
    case .kitchen: return "fork.knife"
    case .vanity: return "bathtub"
    case .closet: return "hanger"
    case .paneling: return "rectangle.split.3x1"
    case .builtin: return "books.vertical"
    case .bar: return "wineglass"
    }
}

/// The small picture of a kitchen shape.
struct KitchenShapeIcon: View {
    let shape: KitchenSpec.Shape

    var body: some View {
        Canvas { ctx, size in
            let w = size.width, h = size.height
            var p = Path()
            switch shape {
            case .oneWall: p.move(to: CGPoint(x: w * 0.15, y: h * 0.2)); p.addLine(to: CGPoint(x: w * 0.85, y: h * 0.2))
            case .L: p.move(to: CGPoint(x: w * 0.15, y: h * 0.8)); p.addLine(to: CGPoint(x: w * 0.15, y: h * 0.2)); p.addLine(to: CGPoint(x: w * 0.85, y: h * 0.2))
            case .U: p.move(to: CGPoint(x: w * 0.15, y: h * 0.8)); p.addLine(to: CGPoint(x: w * 0.15, y: h * 0.2)); p.addLine(to: CGPoint(x: w * 0.85, y: h * 0.2)); p.addLine(to: CGPoint(x: w * 0.85, y: h * 0.8))
            case .galley:
                p.move(to: CGPoint(x: w * 0.15, y: h * 0.2)); p.addLine(to: CGPoint(x: w * 0.85, y: h * 0.2))
                p.move(to: CGPoint(x: w * 0.15, y: h * 0.8)); p.addLine(to: CGPoint(x: w * 0.85, y: h * 0.8))
            }
            ctx.stroke(p, with: .color(Brand.brass), style: StrokeStyle(lineWidth: 5, lineCap: .round, lineJoin: .round))
        }
        .frame(width: 36, height: 36)
        .accessibilityHidden(true)
    }
}
