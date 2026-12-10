import SwiftUI

struct DashboardView: View {
    @Environment(AppModel.self) private var model
    @State private var chatOpen = false
    private var dash: Dashboard? { _ = model.version; return model.engine.call("dashboard", [model.teamId, model.window]) }

    var body: some View {
        ScrollView {
            if let d = dash {
                VStack(alignment: .leading, spacing: 20) {
                    Card {
                        Text(d.title).font(.system(.title2, design: .serif).weight(.bold))
                        Text("Fall 2026 season · \(d.count) players · Synced \(d.lastSync.lowercased())").font(.subheadline).foregroundStyle(Theme.muted)
                        SectionTitle(text: "Availability today").padding(.top, 4)
                        GeometryReader { g in
                            HStack(spacing: 0) {
                                Rectangle().fill(Theme.good).frame(width: g.size.width * CGFloat(d.full) / CGFloat(max(d.count, 1)))
                                Rectangle().fill(Theme.amber).frame(width: g.size.width * CGFloat(d.modified) / CGFloat(max(d.count, 1)))
                                Rectangle().fill(Theme.red)
                            }
                        }
                        .frame(height: 10)
                        HStack(spacing: 18) {
                            Text("**\(d.full)** full go"); Text("**\(d.modified)** modified"); Text("**\(d.out)** out")
                        }.font(.subheadline)
                    }

                    HStack {
                        Text("Flagged players").font(.system(.title3, design: .serif).weight(.bold))
                        Chip(text: "\(d.flagged.count) flagged", color: d.flagged.isEmpty ? Theme.good : Theme.red)
                        Spacer()
                    }
                    VStack(spacing: 0) {
                        ForEach(d.flagged) { p in
                            NavigationLink(value: Route.player(p.id)) { PlayerRowView(p: p).padding(.horizontal, 14).padding(.vertical, 8) }
                                .buttonStyle(.plain)
                            Divider()
                        }
                        if d.flagged.isEmpty { Text("No one is outside her normal range this week.").foregroundStyle(Theme.muted).padding() }
                    }
                    .background(.white).overlay(Rectangle().stroke(Theme.line))

                    if !d.week.isEmpty {
                        Text("This week").font(.system(.title3, design: .serif).weight(.bold))
                        Card {
                            ForEach(Array(d.week.enumerated()), id: \.offset) { i, w in
                                if i == 0 || d.week[i - 1].day != w.day { SectionTitle(text: w.today ? "Today" : w.day).padding(.top, i == 0 ? 0 : 6) }
                                HStack(alignment: .top, spacing: 10) {
                                    Image(systemName: w.kind == "match" ? "sportscourt" : w.kind == "sync" ? "arrow.triangle.2.circlepath" : "checklist")
                                        .foregroundStyle(w.overdue ? Theme.red : Theme.green).frame(width: 22)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(w.text).font(.subheadline.weight(.semibold))
                                        if !w.sub.isEmpty { Text(w.sub).font(.caption).foregroundStyle(Theme.muted) }
                                    }
                                }
                            }
                        }
                    }

                    HStack {
                        Text("Team trends").font(.system(.title3, design: .serif).weight(.bold))
                        Spacer()
                        Text("Team average, \(d.windowLabel)").font(.caption).foregroundStyle(Theme.muted)
                    }
                    WindowPicker()
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                        ForEach(d.trends) { c in
                            NavigationLink(value: Route.trend(player: nil, key: c.key)) { TrendCardView(card: c) }.buttonStyle(.plain)
                        }
                    }
                    AgentButton(title: "Ask about the team") { chatOpen = true }
                }
                .padding(16)
            }
        }
        .screen()
        .navigationTitle("SmartData")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { TeamMenu() } }
        .sheet(isPresented: $chatOpen) { NavigationStack { ChatView(playerId: nil) } }
    }
}

struct RosterView: View {
    @Environment(AppModel.self) private var model
    @State private var query = ""
    @State private var status = "All"
    private var players: [PlayerRow] {
        _ = model.version
        let all: [PlayerRow] = model.engine.call("roster", [model.teamId]) ?? []
        return all.filter { (status == "All" || $0.status == status) && (query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) || "\($0.number)" == query) }
    }
    var body: some View {
        List {
            Picker("Status", selection: $status) {
                ForEach(["All", "Full go", "Modified", "Out"], id: \.self) { Text($0) }
            }
            .pickerStyle(.segmented).listRowBackground(Color.clear).listRowInsets(.init())
            ForEach(players) { p in
                NavigationLink(value: Route.player(p.id)) { PlayerRowView(p: p) }
            }
        }
        .listStyle(.plain)
        .searchable(text: $query, prompt: "Name or number")
        .screen()
        .navigationTitle("Roster")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { TeamMenu() } }
    }
}

struct FlagsView: View {
    @Environment(AppModel.self) private var model
    private var players: [PlayerRow] { _ = model.version; return model.engine.call("flagged", [model.teamId]) ?? [] }
    var body: some View {
        List {
            Section {
                ForEach(players) { p in
                    NavigationLink(value: Route.analysis(p.id)) { PlayerRowView(p: p) }
                        .swipeActions {
                            NavigationLink(value: Route.player(p.id)) { Label("Profile", systemImage: "person") }.tint(Theme.green)
                        }
                }
            } footer: {
                Text(model.meta?.windowNote ?? "").font(.caption)
            }
        }
        .listStyle(.plain)
        .overlay { if players.isEmpty { ContentUnavailableView("No flags", systemImage: "checkmark.seal", description: Text("No one is outside her normal range this week.")) } }
        .screen()
        .navigationTitle("Flags")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { TeamMenu() } }
    }
}
