import Foundation

struct Meta: Decodable {
    let today: String
    let flagWindow: Int
    let windowNote: String
    let model: String
    let base: String
    let metrics: [MetricInfo]
    struct MetricInfo: Decodable, Identifiable {
        let key, name, group, unit, source, about: String
        let rule: String?
        var id: String { key }
    }
}

struct TeamSummary: Decodable, Identifiable, Hashable {
    let id, name, level, coach, lastSync: String
    let count, flagged, out, modified: Int
    var label: String { "\(name) · \(level)" }
}

struct NextMatch: Decodable, Hashable { let status, tone: String }

struct PlayerRow: Decodable, Identifiable, Hashable {
    let id, teamId, name, first, initials: String
    let number: Int
    let position, pos, year, status, statusReason: String
    let concern: String?
    let flagCount: Int
    let flagTitle, category: String?
    let reviewed: Bool
    let stale: String?
    let nextMatch: NextMatch?
}

struct MetricCard: Decodable, Identifiable, Hashable {
    let key, name, group, unit, source, about: String
    let category: String?
    let missing: Bool
    let locked: Bool?
    let value, normal, text, tone: String
    let spark: [Double]
    var id: String { key }
}

struct WeekItem: Decodable, Hashable {
    let day: String
    let today: Bool
    let kind, text, sub: String
    let overdue: Bool
}

struct Dashboard: Decodable {
    let id, title, lastSync: String
    let count, full, modified, out: Int
    let flagged: [PlayerRow]
    let week: [WeekItem]
    let trends: [MetricCard]
    let windowLabel: String
}

struct FlagInfo: Decodable, Identifiable, Hashable {
    let key, title, sub: String
    let since, category: String?
    let severity: Double
    var id: String { key }
}

struct MetricGroup: Decodable, Identifiable {
    let name: String
    let metrics: [MetricCard]
    var id: String { name }
}

struct PlanSummary: Decodable {
    let title, goal: String
    let done, total, items, complete: Int
}

struct Note: Decodable, Hashable { let author, date, text: String }

struct Movement: Decodable { let side: String; let running, cutting, decel: Int }

struct PlayerDetail: Decodable {
    let row: PlayerRow
    let windowLabel: String
    let flags: [FlagInfo]
    let groups: [MetricGroup]
    let hidden: [String]
    let shareRequested: Bool
    let plan: PlanSummary?
    let notes: [Note]
    let movement: Movement?
}

struct TrendPoint: Decodable, Identifiable {
    let date: String
    let value: Double
    let team: Double?
    var id: String { date }
    var day: Date { TrendPoint.parser.date(from: date) ?? .now }
    static let parser: DateFormatter = { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX"); return f }()
}

struct Trend: Decodable {
    let key, name, unit, about, source: String
    let rule: String?
    let value, normalText: String
    let normal, spread: Double?
    let text, tone: String
    let points: [TrendPoint]
    let read: String
    let flagged: Bool
    let windowLabel: String
    let locked: Bool
}

struct Analysis: Decodable {
    struct Risk: Decodable { let level, text: String }
    struct Glance: Decodable { let started: String; let daysAgo: Int?; let trend, trendText, confidence, confidenceWhy: String }
    struct Cause: Decodable, Identifiable { let title, likelihood, evidence: String; let key: String?; var id: String { title } }
    struct Match: Decodable { let status, tone, text, date: String }
    struct Event: Decodable, Identifiable { let date, title, detail: String; var id: String { date + title } }
    struct Step: Decodable, Identifiable { let id, text, detail, why, recheck, owner: String; let inPlan, dismissed: Bool }
    let title, sub, summary, detail, family: String
    let risk: Risk
    let glance: Glance?
    let causes: [Cause]
    let matters: String
    let watch: [String]
    let dataUsed, shareText: String
    let notShared: [String]
    let match: Match
    let events: [Event]
    let steps: [Step]
    let also: [String]
    let planName: String
}

struct Plan: Decodable {
    struct Item: Decodable, Identifiable { let id, text, detail: String; let done: Bool; let owner, why, recheck, source: String }
    let name, title, goal, started: String
    let done, total: Int
    let items: [Item]
}

struct ChatIntro: Decodable { let intro: String; let suggestions: [String]; let label: String }

struct ChatMessage: Codable, Hashable { let role: String; let content: String }

struct AskResult: Decodable {
    let playerId: String?
    let fallback: String
    let messages: [ChatMessage]
}

enum Route: Hashable {
    case player(String)
    case trend(player: String?, key: String)
    case analysis(String)
    case plan(String)
}
