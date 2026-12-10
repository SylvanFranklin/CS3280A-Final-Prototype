import SwiftUI
import Charts

struct PlayerRowView: View {
    let p: PlayerRow
    var body: some View {
        HStack(spacing: 12) {
            Avatar(initials: p.initials, flagged: p.flagCount > 0)
            VStack(alignment: .leading, spacing: 3) {
                Text(p.name).font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                Text(p.flagTitle ?? "#\(p.number) · \(p.position)").font(.subheadline).foregroundStyle(Theme.muted).lineLimit(1)
                if let m = p.nextMatch {
                    (Text("Next match: ").foregroundStyle(Theme.muted) + Text(m.status).foregroundStyle(Theme.tone(m.tone)).bold()).font(.caption)
                } else if p.status != "Full go" {
                    Text(p.status).font(.caption.weight(.semibold)).foregroundStyle(Theme.status(p.status))
                }
            }
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 4) {
                if let c = p.concern { Chip(text: c, color: Theme.concern(c)) }
                if let s = p.stale { Chip(text: "Sync \(s)", color: Theme.amber) }
                if p.reviewed { Chip(text: "Reviewed", color: Theme.good) }
            }
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
    }
}

struct Sparkline: View {
    let values: [Double]
    let color: Color
    var body: some View {
        let lo = values.min() ?? 0, hi = values.max() ?? 1, pad = max((hi - lo) * 0.15, 0.01)
        Chart(Array(values.enumerated()), id: \.offset) { i, v in
            LineMark(x: .value("Day", i), y: .value("Value", v)).interpolationMethod(.catmullRom).foregroundStyle(color)
            AreaMark(x: .value("Day", i), yStart: .value("Low", lo - pad), yEnd: .value("Value", v))
                .interpolationMethod(.catmullRom).foregroundStyle(color.opacity(0.08))
        }
        .chartXAxis(.hidden).chartYAxis(.hidden)
        .chartYScale(domain: (lo - pad)...(hi + pad))
    }
}

struct TrendCardView: View {
    let card: MetricCard
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(card.name).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                Spacer()
                if card.locked == true { Image(systemName: "lock.fill").font(.caption).foregroundStyle(Theme.muted) }
            }
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(card.value).font(.system(.title2, design: .serif).weight(.bold)).foregroundStyle(Theme.ink)
                Text(card.unit).font(.caption2).foregroundStyle(Theme.muted).lineLimit(1)
            }
            Text(card.text).font(.caption.weight(.semibold)).foregroundStyle(Theme.tone(card.tone)).lineLimit(1)
            if card.spark.count > 1 {
                Sparkline(values: card.spark, color: Theme.tone(card.tone)).frame(height: 36)
            } else {
                Text(card.locked == true ? "Not shared by the athlete" : "No recent data").font(.caption2).foregroundStyle(Theme.muted).frame(height: 36)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white)
        .overlay(Rectangle().stroke(Theme.line))
    }
}

struct WindowPicker: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        @Bindable var model = model
        Picker("Time window", selection: $model.window) {
            Text("7 days").tag("7 days"); Text("28 days").tag("28 days"); Text("Season").tag("Season")
        }
        .pickerStyle(.segmented)
    }
}

/// Simple Markdown: **bold** and "- " lists, as the model writes them.
struct MarkdownText: View {
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                if let item = bullet(line) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) { Text(item.0).bold(); inline(item.1) }
                } else { inline(line) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private var lines: [String] {
        text.replacingOccurrences(of: #"(?m)^#+\s*"#, with: "", options: .regularExpression)
            .split(separator: "\n", omittingEmptySubsequences: true).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }
    private func bullet(_ line: String) -> (String, String)? {
        if let r = line.range(of: #"^[-*•]\s+"#, options: .regularExpression) { return ("•", String(line[r.upperBound...])) }
        if let r = line.range(of: #"^\d+[.)]\s+"#, options: .regularExpression) { return (String(line[..<r.upperBound]).trimmingCharacters(in: .whitespaces), String(line[r.upperBound...])) }
        return nil
    }
    private func inline(_ s: String) -> Text {
        let a = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
        return Text(a)
    }
}

struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, maxX: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0 && x + s.width > width { x = 0; y += row + spacing; row = 0 }
            x += s.width + spacing; row = max(row, s.height); maxX = max(maxX, x)
        }
        return CGSize(width: min(maxX, width), height: y + row)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX && x + s.width > bounds.maxX { x = bounds.minX; y += row + spacing; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: .unspecified)
            x += s.width + spacing; row = max(row, s.height)
        }
    }
}

struct AgentButton: View {
    let title: String
    let action: () -> Void
    var body: some View {
        Button(action: action) { Label(title, systemImage: "sparkles") }
            .buttonStyle(PrimaryButtonStyle(color: Theme.gold, text: Theme.green))
    }
}
