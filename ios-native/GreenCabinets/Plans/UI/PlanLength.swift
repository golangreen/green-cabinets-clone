import Foundation

/// Price my plans: lengths typed by people, to and from inches. A port of the website's
/// src/lib/plans/units.ts (`parseLength`, `formatLength`, `lengthFieldText`), so a size typed here
/// reads exactly as it does on greencabinetsny.com. Sizes are stored in inches.
enum PlanLength {
    enum Unit { case ft, inch }

    private static let perInch: [String: Double] = ["m": 39.37007874, "cm": 0.3937007874, "mm": 0.03937007874]

    private static func normalize(_ text: String) -> String {
        var s = text.lowercased()
        for (from, to) in [("\u{2018}", "'"), ("\u{2019}", "'"), ("\u{2032}", "'"), ("\u{00B4}", "'"), ("`", "'"),
                           ("\u{201C}", "\""), ("\u{201D}", "\""), ("\u{2033}", "\""), ("''", "\""),
                           ("\u{00BD}", " 1/2"), ("\u{00BC}", " 1/4"), ("\u{00BE}", " 3/4")] {
            s = s.replacingOccurrences(of: from, with: to)
        }
        s = s.replacingOccurrences(of: #"(\d),(\d{1,2})(?!\d)"#, with: "$1.$2", options: .regularExpression)
        s = s.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        return s.trimmingCharacters(in: .whitespaces)
    }

    private static func groups(_ pattern: String, in s: String) -> [String?]? {
        guard let re = try? NSRegularExpression(pattern: pattern),
              let m = re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) else { return nil }
        return (0..<m.numberOfRanges).map { i in
            let r = m.range(at: i)
            return r.location == NSNotFound ? nil : Range(r, in: s).map { String(s[$0]) }
        }
    }

    /// "6", "6.5", "6 1/2", "1/2" as a number.
    private static func number(_ s: String?) -> Double? {
        guard let t = s?.trimmingCharacters(in: .whitespaces), !t.isEmpty else { return nil }
        if let g = groups(#"^(\d+(?:\.\d+)?)\s+(\d+)/(\d+)$"#, in: t), let a = Double(g[1] ?? ""), let n = Double(g[2] ?? ""), let d = Double(g[3] ?? "") {
            return d != 0 ? a + n / d : nil
        }
        if let g = groups(#"^(\d+)/(\d+)$"#, in: t), let n = Double(g[1] ?? ""), let d = Double(g[2] ?? "") {
            return d != 0 ? n / d : nil
        }
        if groups(#"^(\d+(?:\.\d+)?|\.\d+)$"#, in: t) != nil { return Double(t) }
        return nil
    }

    private static let num = #"(\d+(?:\.\d+)?(?:\s+\d+/\d+)?|\d+/\d+|\.\d+)"#
    private static let ftWord = #"(?:'|ft\.?|feet|foot)"#
    private static let inWord = #"(?:"|in\.?|inch|inches)"#

    private static func finish(_ v: Double?) -> Double? {
        guard let v, v.isFinite, v > 0 else { return nil }
        return (v * 16).rounded() / 16
    }

    /// What a person typed, in inches (to 1/16 in), or nil when it is not a length above zero.
    static func parse(_ text: String, unit: Unit = .ft) -> Double? {
        let s = normalize(text)
        if s.isEmpty { return nil }

        if let g = groups("^\(num)\\s*(mm|cm|m|meters?|metres?)$", in: s), let n = number(g[1]) {
            let u = (g[2] ?? "").hasPrefix("mm") ? "mm" : (g[2] ?? "").hasPrefix("cm") ? "cm" : "m"
            return finish((n * perInch[u]! * 4).rounded() / 4)
        }
        if let g = groups("^\(num)\\s*\(ftWord)\\s*(?:-|,|and)?\\s*(?:\(num)\\s*\(inWord)?)?$", in: s) {
            let ft = number(g[1])
            let inch = g[2] != nil ? number(g[2]) : 0
            if let ft, let inch { return finish(ft * 12 + inch) }
            return nil
        }
        if let g = groups("^\(num)\\s*\(inWord)$", in: s) { return finish(number(g[1])) }
        if let g = groups(#"^(\d+)\s*-\s*(\d+(?:\.\d+)?)$"#, in: s), let a = Double(g[1] ?? ""), let b = Double(g[2] ?? "") {
            return finish(a * 12 + b)
        }
        if let g = groups(#"^(\d+)\s+(\d+(?:\.\d+)?(?:\s+\d+/\d+)?)$"#, in: s), let a = Double(g[1] ?? ""), let inch = number(g[2]), inch < 12 {
            return finish(a * 12 + inch)
        }
        guard let n = number(s) else { return nil }
        return finish(unit == .ft ? (n > 40 ? n : n * 12) : n)
    }

    private static let fractions: [(Double, String)] = [(0.25, "1/4"), (0.5, "1/2"), (0.75, "3/4")]

    /// "12 ft 6 in", "8 in", "12 ft", "2 ft 6 1/2 in" (to the nearest 1/4 in).
    static func format(_ inches: Double) -> String {
        guard inches.isFinite, inches > 0 else { return "0 in" }
        let q = (inches * 4).rounded() / 4
        var ft = (q / 12).rounded(.down)
        var rest = ((q - ft * 12) * 4).rounded() / 4
        if rest >= 12 { ft += 1; rest -= 12 }
        let whole = rest.rounded(.down)
        let frac = fractions.first { abs(rest - whole - $0.0) < 0.01 }?.1
        var inText = ""
        if rest != 0 {
            inText = "\(whole > 0 ? String(Int(whole)) : "")\(whole > 0 && frac != nil ? " " : "")\(frac ?? "") in".trimmingCharacters(in: .whitespaces)
        }
        if ft > 0, !inText.isEmpty { return "\(Int(ft)) ft \(inText)" }
        if ft > 0 { return "\(Int(ft)) ft" }
        return inText.isEmpty ? "0 in" : inText
    }

    /// What a field shows for a stored length, in a form `parse` reads back.
    static func fieldText(_ inches: Double?, unit: Unit = .ft) -> String {
        guard let inches, inches > 0 else { return "" }
        if unit == .inch, inches < 60 {
            let q = (inches * 4).rounded() / 4
            let whole = q.rounded(.down)
            let frac = fractions.first { abs(q - whole - $0.0) < 0.01 }?.1
            return "\(Int(whole))\(frac.map { " \($0)" } ?? "") in"
        }
        return format(inches)
    }

    /// A camera measure (meters) as inches, rounded to 1/8 in.
    static func inches(fromMeters m: Double) -> Double {
        (m * 39.3701 * 8).rounded() / 8
    }
}
