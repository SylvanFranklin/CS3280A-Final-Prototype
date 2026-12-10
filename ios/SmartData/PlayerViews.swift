import SwiftUI
import Charts

struct PlayerView: View {
    @Environment(AppModel.self) private var model
    let playerId: String
    @State private var chatOpen = false
    @State private var note = ""
    private var d: PlayerDetail? { _ = model.version; return model.engine.call("player", [model.teamId, playerId, model.window]) }

    var body: some View {
        ScrollView {
            if let d {
                let p = d.row
                VStack(alignment: .leading, spacing: 18) {
                    HStack(spacing: 14) {
                        Avatar(initials: p.initials, flagged: p.flagCount > 0, size: 60)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(p.name).font(.system(.title2, design: .serif).weight(.bold))
                            Text("#\(p.number) · \(p.position) · \(p.year)").font(.subheadline).foregroundStyle(Theme.muted)
                            HStack { Chip(text: p.status, color: Theme.status(p.status)); if let c = p.concern { Chip(text: "\(c) concern", color: Theme.concern(c)) } }
                        }
                    }
                    if !p.statusReason.isEmpty { Text(p.statusReason).font(.subheadline).foregroundStyle(Theme.muted) }
                    if let s = p.stale {
                        Card(accent: Theme.amber) { Text("Her wearable hasn’t synced since \(s). Recent data is missing.").font(.subheadline) }
                    }

                    if !d.flags.isEmpty {
                        Card(accent: Theme.red) {
                            SectionTitle(text: "Active flags")
                            ForEach(d.flags) { f in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(f.title).font(.headline)
                                    Text(f.sub + (f.since.map { " Since \($0)." } ?? "")).font(.subheadline).foregroundStyle(Theme.muted)
                                }
                            }
                            NavigationLink(value: Route.analysis(playerId)) { Label("Open Agent analysis", systemImage: "sparkles") }
                                .buttonStyle(PrimaryButtonStyle())
                        }
                    } else {
                        Card(accent: Theme.good) { Text("Every metric is inside her normal range.").font(.subheadline) }
                    }

                    NavigationLink(value: Route.plan(playerId)) {
                        Card {
                            HStack {
                                VStack(alignment: .leading, spacing: 4) {
                                    SectionTitle(text: "Plan")
                                    if let plan = d.plan {
                                        Text(plan.title).font(.headline).foregroundStyle(Theme.ink)
                                        Text("\(plan.done) of \(plan.total) sessions · \(plan.complete) of \(plan.items) steps done").font(.subheadline).foregroundStyle(Theme.muted)
                                        ProgressView(value: Double(plan.done), total: Double(max(plan.total, 1))).tint(Theme.good)
                                    } else {
                                        Text("No plan yet").font(.headline).foregroundStyle(Theme.ink)
                                    }
                                }
                                Image(systemName: "chevron.right").foregroundStyle(Theme.muted)
                            }
                        }
                    }
                    .buttonStyle(.plain)

                    AgentButton(title: "Ask the Agent about \(p.first)") { chatOpen = true }

                    HStack { Text("Trends").font(.system(.title3, design: .serif).weight(.bold)); Spacer(); Text(d.windowLabel).font(.caption).foregroundStyle(Theme.muted) }
                    WindowPicker()
                    ForEach(d.groups) { g in
                        SectionTitle(text: g.name)
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                            ForEach(g.metrics) { c in
                                NavigationLink(value: Route.trend(player: playerId, key: c.key)) { TrendCardView(card: c) }.buttonStyle(.plain)
                            }
                        }
                    }
                    if let mv = d.movement {
                        Card {
                            SectionTitle(text: "Share of load on her \(mv.side) leg")
                            MoveBar(label: "Running", value: mv.running)
                            MoveBar(label: "Cutting", value: mv.cutting)
                            MoveBar(label: "Decelerating", value: mv.decel)
                        }
                    }

                    Card {
                        SectionTitle(text: "Data sharing")
                        if d.hidden.isEmpty {
                            Text("\(p.first) shares all of her data with staff.").font(.subheadline)
                        } else {
                            Text("\(p.first) doesn’t share: \(d.hidden.joined(separator: ", ")). The Agent does not use it.").font(.subheadline)
                            Button(d.shareRequested ? "Request sent" : "Ask \(p.first) to share") {
                                model.engine.run("requestShare", [model.teamId, playerId])
                                model.changed("Request sent. She chooses what to share.")
                            }
                            .buttonStyle(SecondaryButtonStyle()).disabled(d.shareRequested)
                        }
                    }

                    Card {
                        SectionTitle(text: "Notes")
                        HStack {
                            TextField("Add a note…", text: $note).padding(10).overlay(Rectangle().stroke(Theme.line))
                            Button("Save") {
                                model.engine.run("addNote", [model.teamId, playerId, note]); note = ""; model.changed("Note saved.")
                            }
                            .disabled(note.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                        ForEach(Array(d.notes.enumerated()), id: \.offset) { _, n in
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(n.author) · \(n.date)").font(.caption).foregroundStyle(Theme.muted)
                                Text(n.text).font(.subheadline)
                            }
                            .padding(.top, 4)
                        }
                    }
                }
                .padding(16)
            }
        }
        .screen()
        .navigationTitle(d?.row.name ?? "Athlete")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $chatOpen) { NavigationStack { ChatView(playerId: playerId) } }
    }
}

struct MoveBar: View {
    let label: String
    let value: Int
    var body: some View {
        HStack {
            Text(label).font(.subheadline).frame(width: 100, alignment: .leading)
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Rectangle().fill(Theme.line)
                    Rectangle().fill(value >= 55 ? Theme.red : Theme.green).frame(width: g.size.width * CGFloat(value) / 100)
                    Rectangle().fill(Theme.ink).frame(width: 1).offset(x: g.size.width / 2)
                }
            }
            .frame(height: 10)
            Text("\(value)%").font(.subheadline.monospacedDigit()).frame(width: 44, alignment: .trailing)
        }
    }
}

struct TrendView: View {
    @Environment(AppModel.self) private var model
    let playerId: String?
    let key: String
    @State private var chatOpen = false
    private var t: Trend? { _ = model.version; return model.engine.call("trend", [model.teamId, playerId ?? "", key, model.window]) }

    var body: some View {
        ScrollView {
            if let t {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(t.name).font(.system(.title2, design: .serif).weight(.bold))
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(t.value).font(.system(.largeTitle, design: .serif).weight(.bold))
                            Text(t.unit).foregroundStyle(Theme.muted)
                        }
                        Text("\(t.text) · normal \(t.normalText)").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.tone(t.tone))
                    }
                    WindowPicker()
                    if t.locked {
                        Card(accent: Theme.amber) { Text("This athlete doesn’t share this metric, so SmartData can’t show it.").font(.subheadline) }
                    } else {
                        Card { chart(t).frame(height: 240) }
                    }
                    Card(accent: Theme.agent, background: Theme.agentBG) {
                        Label("Agent’s read", systemImage: "sparkles").font(.caption.weight(.bold)).foregroundStyle(Theme.agent)
                        Text(t.read).font(.subheadline)
                        if t.flagged, let pid = playerId {
                            NavigationLink(value: Route.analysis(pid)) { Label("Analyze this flag", systemImage: "sparkles") }
                                .buttonStyle(PrimaryButtonStyle(color: Theme.gold, text: Theme.green))
                        }
                        Button("Ask a follow-up") { chatOpen = true }.font(.subheadline.weight(.semibold)).foregroundStyle(Theme.agent)
                    }
                    Card {
                        SectionTitle(text: "About this metric")
                        Text(t.about).font(.subheadline)
                        Text("Source: \(t.source)").font(.caption).foregroundStyle(Theme.muted)
                        if let r = t.rule { Text("Flagged when it \(r).").font(.caption).foregroundStyle(Theme.muted) }
                    }
                }
                .padding(16)
            }
        }
        .screen()
        .navigationTitle(t?.name ?? "Trend")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $chatOpen) { NavigationStack { ChatView(playerId: playerId) } }
    }

    @ChartContentBuilder
    private func marks(_ t: Trend) -> some ChartContent {
        if let n = t.normal, let s = t.spread, let first = t.points.first, let last = t.points.last {
            RectangleMark(xStart: .value("Start", first.day), xEnd: .value("End", last.day), yStart: .value("Low", n - 2 * s), yEnd: .value("High", n + 2 * s))
                .foregroundStyle(Theme.green.opacity(0.07))
            RuleMark(y: .value("Normal", n)).foregroundStyle(Theme.green.opacity(0.6)).lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 3]))
        }
        ForEach(t.points) { p in
            if let team = p.team {
                LineMark(x: .value("Date", p.day), y: .value("Value", team), series: .value("Series", "Team average"))
                    .foregroundStyle(Theme.muted.opacity(0.6)).lineStyle(StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
            }
            LineMark(x: .value("Date", p.day), y: .value("Value", p.value), series: .value("Series", playerId == nil ? "Team" : "Her"))
                .foregroundStyle(Theme.tone(t.tone)).interpolationMethod(.monotone)
        }
    }

    private func chart(_ t: Trend) -> some View {
        let values = t.points.flatMap { [$0.value] + ($0.team.map { [$0] } ?? []) } + (t.normal.map { [$0] } ?? [])
        let lo = values.min() ?? 0, hi = values.max() ?? 1, pad = max((hi - lo) * 0.12, 0.05)
        return VStack(alignment: .leading, spacing: 8) {
            Chart { marks(t) }
                .chartYScale(domain: (lo - pad)...(hi + pad))
                .chartXAxis { AxisMarks(values: .automatic(desiredCount: 4)) { _ in AxisGridLine(); AxisValueLabel(format: .dateTime.month(.abbreviated).day()) } }
            HStack(spacing: 14) {
                Label(playerId == nil ? "Team" : "Her data", systemImage: "line.diagonal").foregroundStyle(Theme.tone(t.tone))
                if playerId != nil { Label("Team average", systemImage: "line.diagonal").foregroundStyle(Theme.muted) }
                Label("Her normal", systemImage: "rectangle.fill").foregroundStyle(Theme.green.opacity(0.5))
            }
            .font(.caption2)
        }
    }
}
