import SwiftUI
import Observation

/// App state. Data comes from Engine (the web's JS); bump "version" after a change so views read it again.
@MainActor @Observable
final class AppModel {
    var version = 0
    var window = "7 days" { didSet { version += 1 } }
    var teamId: String = UserDefaults.standard.string(forKey: "teamId") ?? "varsity" {
        didSet { UserDefaults.standard.set(teamId, forKey: "teamId") }
    }
    var signedIn: Bool = UserDefaults.standard.bool(forKey: "signedIn") {
        didSet { UserDefaults.standard.set(signedIn, forKey: "signedIn") }
    }
    var chats: [String: [ChatTurn]] = [:]
    var toast: String?

    @ObservationIgnored let engine = Engine.shared
    @ObservationIgnored lazy var meta: Meta? = engine.call("meta")
    @ObservationIgnored lazy var teams: [TeamSummary] = engine.call("teams") ?? []
    var team: TeamSummary? { teams.first { $0.id == teamId } }

    func changed(_ message: String? = nil) {
        version += 1
        if let message { showToast(message) }
    }

    func showToast(_ message: String) {
        toast = message
        Task { try? await Task.sleep(for: .seconds(2.5)); if toast == message { toast = nil } }
    }
}

struct ChatTurn: Identifiable, Hashable {
    enum Source: Hashable { case user, model, rules, pending }
    let id = UUID()
    var source: Source
    var text: String
}

/// Settings for the live model. Default: Qwen4 on the "mbp" Mac, shared on the tailnet.
enum LLMSettings {
    static let defaultBase = "https://mbp.tailb2728e.ts.net/v1"
    static let defaultModel = "Qwen4-35B-A3B-oQ4e-mtp"
}
