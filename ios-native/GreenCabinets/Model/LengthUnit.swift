import Foundation

/// Units for measurements, remembered between launches.
enum LengthUnit: String, CaseIterable, Identifiable, Codable {
    case ftin, inch, cm, none
    var id: String { rawValue }
    var label: String {
        switch self {
        case .ftin: return "Ft + in"
        case .inch: return "Inches"
        case .cm: return "Cm"
        case .none: return "None"
        }
    }

    /// A length in this unit; "" when the drawing should carry no sizes.
    func length(_ m: Double) -> String {
        switch self {
        case .ftin:
            let total = Int((m * 39.3701).rounded())
            let ft = total / 12, inch = total % 12
            return inch == 0 ? "\(ft)'" : "\(ft)' \(inch)\""
        case .inch: return "\(Int((m * 39.3701).rounded()))\""
        case .cm: return "\(Int((m * 100).rounded())) cm"
        case .none: return ""
        }
    }

    func area(_ m2: Double) -> String {
        switch self {
        case .cm: return String(format: "%.1f m²", m2)
        case .none: return ""
        default: return "\(Int((m2 * 10.7639).rounded()).formatted()) sq ft"
        }
    }

    /// Sizes for text summaries, never blank
    var forText: LengthUnit { self == .none ? .ftin : self }
}
