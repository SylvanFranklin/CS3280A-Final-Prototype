import Foundation
import JavaScriptCore

/// Runs the website's own data.js, agent.js, llm.js and app.js in JavaScriptCore,
/// so the iOS app shows the same athletes, flags and Agent analysis as the web.
/// bridge.js exposes them as JSON (the SD object).
@MainActor
final class Engine {
    static let shared = Engine()
    private let context: JSContext
    private let decoder = JSONDecoder()

    private init() {
        context = JSContext()!
        context.exceptionHandler = { _, error in
            print("JS error:", error?.toString() ?? "unknown")
        }
        let log: @convention(block) (String) -> Void = { print("JS:", $0) }
        let kvGet: @convention(block) (String) -> String? = { UserDefaults.standard.string(forKey: "js." + $0) }
        let kvSet: @convention(block) (String, String) -> Void = { key, value in
            if value.isEmpty { UserDefaults.standard.removeObject(forKey: "js." + key) }
            else { UserDefaults.standard.set(value, forKey: "js." + key) }
        }
        context.setObject(log, forKeyedSubscript: "__log" as NSString)
        context.setObject(kvGet, forKeyedSubscript: "__kvGet" as NSString)
        context.setObject(kvSet, forKeyedSubscript: "__kvSet" as NSString)
        for name in ["shim", "data", "agent", "llm", "app", "bridge"] {
            guard let url = Bundle.main.url(forResource: name, withExtension: "js")
                    ?? Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "JS"),
                  let source = try? String(contentsOf: url, encoding: .utf8) else {
                print("Missing script", name); continue
            }
            context.evaluateScript(source, withSourceURL: url)
        }
    }

    /// Calls SD[fn](...args) and decodes the JSON it returns.
    func call<T: Decodable>(_ fn: String, _ args: [Any] = [], as type: T.Type = T.self) -> T? {
        guard let sd = context.objectForKeyedSubscript("SD"),
              let value = sd.invokeMethod(fn, withArguments: args),
              value.isString, let json = value.toString(), let data = json.data(using: .utf8) else { return nil }
        do { return try decoder.decode(T.self, from: data) }
        catch { print("Decode \(fn):", error); return nil }
    }

    @discardableResult
    func run(_ fn: String, _ args: [Any] = []) -> Bool { call(fn, args, as: Bool.self) ?? false }
}
