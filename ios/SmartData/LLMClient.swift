import Foundation

/// Streams a reply from an OpenAI-compatible /chat/completions endpoint (oMLX serving Qwen4).
enum LLMClient {
    struct Failure: LocalizedError { let message: String; var errorDescription: String? { message } }

    static var base: String { UserDefaults.standard.string(forKey: "llm.base").flatMap { $0.isEmpty ? nil : $0 } ?? LLMSettings.defaultBase }
    static var model: String { UserDefaults.standard.string(forKey: "llm.model").flatMap { $0.isEmpty ? nil : $0 } ?? LLMSettings.defaultModel }
    static var enabled: Bool { UserDefaults.standard.object(forKey: "llm.enabled") as? Bool ?? true }

    private static var session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 30
        return URLSession(configuration: c)
    }()

    /// Yields the full text so far after each token.
    static func stream(_ messages: [ChatMessage]) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    guard enabled else { throw Failure(message: "The live model is off in Settings.") }
                    guard let url = URL(string: base.trimmingCharacters(in: .whitespaces) + "/chat/completions") else { throw Failure(message: "The server address is not valid.") }
                    var request = URLRequest(url: url)
                    request.httpMethod = "POST"
                    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                    let body: [String: Any] = [
                        "model": model, "stream": true, "temperature": 0.3, "max_tokens": 600,
                        "chat_template_kwargs": ["enable_thinking": false],
                        "messages": messages.map { ["role": $0.role, "content": $0.content] },
                    ]
                    request.httpBody = try JSONSerialization.data(withJSONObject: body)
                    let (bytes, response) = try await session.bytes(for: request)
                    guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                        var detail = ""
                        for try await line in bytes.lines { detail += line; if detail.count > 300 { break } }
                        throw Failure(message: "The model server answered \((response as? HTTPURLResponse)?.statusCode ?? 0): \(detail)")
                    }
                    var text = ""
                    for try await line in bytes.lines {
                        guard line.hasPrefix("data:") else { continue }
                        let data = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                        if data == "[DONE]" { break }
                        guard let json = try? JSONSerialization.jsonObject(with: Data(data.utf8)) as? [String: Any],
                              let choice = (json["choices"] as? [[String: Any]])?.first,
                              let delta = choice["delta"] as? [String: Any],
                              let piece = delta["content"] as? String, !piece.isEmpty else { continue }
                        text += piece
                        continuation.yield(text)
                    }
                    if text.isEmpty { throw Failure(message: "The model sent an empty reply.") }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    /// GET /models. Returns the model names, or throws.
    static func check() async throws -> [String] {
        guard let url = URL(string: base.trimmingCharacters(in: .whitespaces) + "/models") else { throw Failure(message: "The server address is not valid.") }
        var request = URLRequest(url: url); request.timeoutInterval = 8
        let (data, _) = try await session.data(for: request)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        return (json?["data"] as? [[String: Any]])?.compactMap { $0["id"] as? String } ?? []
    }
}
