import Foundation
import JavaScriptCore

/// Why an engine call did not give an answer.
enum PlansEngineError: Error, Equatable, CustomStringConvertible {
    /// The script did not load, the call is unknown, or the engine threw. The text is for logs, not for customers.
    case script(String)
    /// The engine answered, but not with the shape asked for.
    case decode(String)

    var description: String {
        switch self {
        case .script(let m): return "plans engine: \(m)"
        case .decode(let m): return "plans engine answer: \(m)"
        }
    }
}

/// Runs plans-engine.js (the website's room layout, pricing, drawings and plan-merging code,
/// bundled for the app) in JavaScriptCore. The script defines one global, `GCPlans`, whose
/// `call(name, argsJson)` answers `{"ok": result}` or `{"error": "message"}` and never throws.
///
/// One JSContext, main thread only (a JSContext is not thread safe). The engine ships inside the
/// app build and is never downloaded. Callers treat any thrown error as "we'll confirm the price
/// by email" for that room: it never blocks sending.
@MainActor
final class PlansEngine {
    /// The engine inside this app: `plans-engine.js` from the main bundle. If the file is missing
    /// or will not run, the engine still exists and every call throws `.script`.
    static let shared: PlansEngine = {
        guard let url = Bundle.main.url(forResource: "plans-engine", withExtension: "js") else {
            return PlansEngine(unavailable: "plans-engine.js is not in the app")
        }
        do {
            return try PlansEngine(scriptURL: url)
        } catch {
            return PlansEngine(unavailable: "\(error)")
        }
    }()

    private let context: JSContext?
    private let host: JSValue?
    private let unavailable: String?

    init(scriptURL: URL) throws(PlansEngineError) {
        let source: String
        do {
            source = try String(contentsOf: scriptURL, encoding: .utf8)
        } catch {
            throw .script("cannot read \(scriptURL.lastPathComponent)")
        }
        guard let context = JSContext() else { throw .script("no JavaScript context") }
        context.evaluateScript(source, withSourceURL: scriptURL)
        guard context.exception == nil, let host = context.objectForKeyedSubscript("GCPlans"), host.isObject,
              let call = host.objectForKeyedSubscript("call"), !call.isUndefined else {
            throw .script("the script did not define GCPlans.call: \(context.exception?.toString() ?? "unknown")")
        }
        self.context = context
        self.host = host
        self.unavailable = nil
    }

    private init(unavailable reason: String) {
        context = nil
        host = nil
        unavailable = reason
    }

    /// Calls the engine. `args` is encoded as JSON; the answer is decoded as `R`.
    func call<A: Encodable, R: Decodable>(_ name: String, _ args: A) throws(PlansEngineError) -> R {
        let argsJSON: String
        do {
            argsJSON = String(decoding: try JSONEncoder().encode(args), as: UTF8.self)
        } catch {
            throw .decode("cannot encode the arguments of \(name): \(error)")
        }
        return try decodeAnswer(name, try run(name, argsJSON))
    }

    /// Calls the engine with no arguments (`{}`), such as `version` or `catalog`.
    func call<R: Decodable>(_ name: String) throws(PlansEngineError) -> R {
        try decodeAnswer(name, try run(name, "{}"))
    }

    // MARK: - Private

    /// The raw JSON text the engine answered.
    private func run(_ name: String, _ argsJSON: String) throws(PlansEngineError) -> String {
        if let unavailable { throw .script(unavailable) }
        guard let host, let context else { throw .script("the engine is not loaded") }
        context.exception = nil
        let answer = host.invokeMethod("call", withArguments: [name, argsJSON])
        if let exception = context.exception {
            context.exception = nil
            throw .script("\(name): \(exception.toString() ?? "a JavaScript error")")
        }
        guard let answer, answer.isString, let text = answer.toString() else {
            throw .script("\(name): the engine did not answer with text")
        }
        return text
    }

    /// `{"ok": value}` gives the value; `{"error": message}` is a script error.
    private func decodeAnswer<R: Decodable>(_ name: String, _ text: String) throws(PlansEngineError) -> R {
        do {
            return try JSONDecoder().decode(Answer<R>.self, from: Data(text.utf8)).value
        } catch let e as PlansEngineError {
            throw e
        } catch {
            throw .decode("\(name): \(error)")
        }
    }

    /// The envelope. Decoding by hand so `{"ok": null}` is a value (nil) and not a missing one.
    private struct Answer<R: Decodable>: Decodable {
        let value: R

        enum Keys: String, CodingKey { case ok, error }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            if let message = try c.decodeIfPresent(String.self, forKey: .error) {
                throw PlansEngineError.script(message)
            }
            guard c.contains(.ok) else { throw PlansEngineError.decode("the answer has neither ok nor error") }
            value = try c.decode(R.self, forKey: .ok)
        }
    }
}
