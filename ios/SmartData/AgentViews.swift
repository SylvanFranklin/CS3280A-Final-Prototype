import SwiftUI

struct AnalysisView: View {
    @Environment(AppModel.self) private var model
    let playerId: String
    @State private var chatOpen = false
    private var a: Analysis? { _ = model.version; return model.engine.call("analysis", [model.teamId, playerId]) }
    private var row: PlayerRow? { _ = model.version; return model.engine.call("player", [model.teamId, playerId, model.window], as: PlayerDetail.self)?.row }

    var body: some View {
        ScrollView {
            if let a, let p = row {
                VStack(alignment: .leading, spacing: 16) {
                    Card(accent: Theme.red) {
                        HStack { Label("Agent analysis", systemImage: "sparkles").font(.caption.weight(.bold)).foregroundStyle(Theme.agent); Spacer(); Chip(text: "\(a.risk.level) risk", color: Theme.concern(a.risk.level)) }
                        Text(a.title).font(.system(.title2, design: .serif).weight(.bold))
                        Text(a.sub).font(.subheadline).foregroundStyle(Theme.muted)
                        Text(a.summary).font(.body.weight(.semibold)).padding(.top, 4)
                        Text(a.detail).font(.subheadline)
                        if let g = a.glance {
                            Divider()
                            Text("Since \(g.started) · \(g.trendText)").font(.caption).foregroundStyle(Theme.muted)
                            Text("Confidence: \(g.confidence). \(g.confidenceWhy)").font(.caption).foregroundStyle(Theme.muted)
                        }
                        if !a.also.isEmpty { Text("Also flagged: \(a.also.joined(separator: "; "))").font(.caption).foregroundStyle(Theme.muted) }
                    }

                    Card(accent: Theme.tone(a.match.tone)) {
                        SectionTitle(text: "Next match · \(a.match.date)")
                        Text(a.match.status).font(.headline).foregroundStyle(Theme.tone(a.match.tone))
                        Text(a.match.text).font(.subheadline)
                    }

                    Text("Possible causes").font(.system(.title3, design: .serif).weight(.bold))
                    ForEach(a.causes) { c in
                        Card {
                            HStack(alignment: .top) {
                                Text(c.title).font(.headline)
                                Spacer()
                                Chip(text: c.likelihood, color: Theme.likelihood(c.likelihood))
                            }
                            Text(c.evidence).font(.subheadline)
                            if let k = c.key {
                                NavigationLink(value: Route.trend(player: playerId, key: k)) { Text("See the data →").font(.subheadline.weight(.semibold)) }
                            }
                        }
                    }
                    if !a.notShared.isEmpty {
                        Card(accent: Theme.amber) { Text("\(p.first) doesn’t share \(a.notShared.joined(separator: ", ")). Causes that need it show as “Can’t check”.").font(.subheadline) }
                    }

                    HStack {
                        Text("Recommended steps").font(.system(.title3, design: .serif).weight(.bold))
                        Spacer()
                        let todo = a.steps.filter { !$0.inPlan && !$0.dismissed }
                        if !todo.isEmpty {
                            Button("Add all") {
                                todo.forEach { model.engine.run("addStep", [model.teamId, playerId, $0.id]) }
                                model.changed("Added \(todo.count) steps to \(a.planName).")
                            }
                            .font(.subheadline.weight(.semibold))
                        }
                    }
                    ForEach(Array(a.steps.enumerated()), id: \.element.id) { i, s in
                        if !s.dismissed {
                            Card {
                                HStack(alignment: .top, spacing: 10) {
                                    Text("\(i + 1)").font(.subheadline.weight(.bold)).frame(width: 26, height: 26).foregroundStyle(Theme.green).background(Theme.gold)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(s.text).font(.headline)
                                        Text(s.detail).font(.subheadline)
                                        Text("Why this helps: \(s.why)").font(.caption).foregroundStyle(Theme.muted)
                                        Text("\(s.owner) · \(s.recheck)").font(.caption.weight(.semibold)).foregroundStyle(Theme.green)
                                    }
                                }
                                HStack {
                                    if s.inPlan {
                                        Label("In \(a.planName)", systemImage: "checkmark").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.good)
                                    } else {
                                        Button("Add to plan") { model.engine.run("addStep", [model.teamId, playerId, s.id]); model.changed("Added to \(a.planName).") }
                                            .buttonStyle(PrimaryButtonStyle())
                                        Button("Dismiss") { model.engine.run("dismissStep", [model.teamId, playerId, s.id]); model.changed("Recommendation dismissed.") }
                                            .buttonStyle(SecondaryButtonStyle())
                                    }
                                }
                            }
                        }
                    }

                    Card {
                        SectionTitle(text: "Why it matters")
                        Text(a.matters).font(.subheadline)
                        SectionTitle(text: "Watch for").padding(.top, 6)
                        ForEach(a.watch, id: \.self) { w in Text("• \(w)").font(.subheadline) }
                    }

                    Card {
                        SectionTitle(text: "How it developed")
                        ForEach(a.events) { e in
                            HStack(alignment: .top, spacing: 10) {
                                Text(e.date).font(.caption.weight(.bold)).frame(width: 50, alignment: .leading).foregroundStyle(Theme.green)
                                VStack(alignment: .leading, spacing: 2) { Text(e.title).font(.subheadline.weight(.semibold)); Text(e.detail).font(.caption).foregroundStyle(Theme.muted) }
                            }
                        }
                    }

                    AgentButton(title: "Ask the Agent about \(p.first)") { chatOpen = true }
                    HStack {
                        ShareLink(item: a.shareText) { Label("Share summary", systemImage: "square.and.arrow.up") }.buttonStyle(SecondaryButtonStyle())
                        Button(p.reviewed ? "Reviewed" : "Mark reviewed") { model.engine.run("review", [model.teamId, playerId]); model.changed("Flag marked as reviewed.") }
                            .buttonStyle(SecondaryButtonStyle()).disabled(p.reviewed)
                    }
                    Text(a.dataUsed).font(.caption).foregroundStyle(Theme.muted)
                }
                .padding(16)
            } else {
                ContentUnavailableView("No active flags", systemImage: "checkmark.seal", description: Text("Every metric is inside her normal range."))
            }
        }
        .screen()
        .navigationTitle(row?.name ?? "Agent analysis")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { NavigationLink(value: Route.player(playerId)) { Image(systemName: "person.crop.circle") } } }
        .sheet(isPresented: $chatOpen) { NavigationStack { ChatView(playerId: playerId) } }
    }
}

struct PlanView: View {
    @Environment(AppModel.self) private var model
    let playerId: String
    private var plan: Plan? { _ = model.version; return model.engine.call("plan", [model.teamId, playerId]) }

    var body: some View {
        List {
            if let plan {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(plan.title).font(.system(.title3, design: .serif).weight(.bold))
                        if !plan.goal.isEmpty { Text(plan.goal).font(.subheadline).foregroundStyle(Theme.muted) }
                        ProgressView(value: Double(plan.done), total: Double(max(plan.total, 1))).tint(Theme.good)
                        HStack {
                            Text("\(plan.done) of \(plan.total) sessions").font(.subheadline.weight(.semibold))
                            Spacer()
                            Button { model.engine.run("logSession", [model.teamId, playerId, -1]); model.changed() } label: { Image(systemName: "minus") }.buttonStyle(.bordered)
                            Button { model.engine.run("logSession", [model.teamId, playerId, 1]); model.changed("Session logged.") } label: { Text("Log session") }.buttonStyle(.borderedProminent)
                        }
                    }
                    .padding(.vertical, 4)
                }
                Section("Steps") {
                    ForEach(plan.items) { item in
                        Button {
                            model.engine.run("toggleItem", [model.teamId, playerId, item.id, !item.done]); model.changed()
                        } label: {
                            HStack(alignment: .top, spacing: 12) {
                                Image(systemName: item.done ? "checkmark.square.fill" : "square").foregroundStyle(item.done ? Theme.good : Theme.muted).font(.title3)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(item.text).font(.subheadline.weight(.semibold)).strikethrough(item.done).foregroundStyle(Theme.ink)
                                    if !item.detail.isEmpty { Text(item.detail).font(.caption).foregroundStyle(Theme.muted) }
                                    let meta = [item.owner, item.recheck, item.source.isEmpty ? "" : "From \(item.source)"].filter { !$0.isEmpty }.joined(separator: " · ")
                                    if !meta.isEmpty { Text(meta).font(.caption2).foregroundStyle(Theme.green) }
                                }
                            }
                        }
                    }
                    if plan.items.isEmpty { Text("No steps yet. Add them from the Agent analysis.").foregroundStyle(Theme.muted) }
                }
            } else {
                ContentUnavailableView("No plan yet", systemImage: "list.bullet.clipboard", description: Text("Add a recommended step from the Agent analysis to start one."))
            }
        }
        .navigationTitle(plan?.name ?? "Plan")
        .navigationBarTitleDisplayMode(.inline)
        .screen()
    }
}

struct ChatView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State var playerId: String?
    var embedded = false
    @State private var input = ""
    @State private var busy = false
    @FocusState private var focused: Bool

    private var key: String { playerId.map { "p:" + $0 } ?? "t:" + model.teamId }
    private var turns: [ChatTurn] { model.chats[key] ?? [] }
    private var intro: ChatIntro? { model.engine.call("chatIntro", [model.teamId, playerId ?? ""]) }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Context: ").foregroundStyle(Theme.muted) + Text(intro?.label ?? "").bold()
                Spacer()
                if playerId != nil { Button("Whole team") { playerId = nil }.font(.subheadline.weight(.semibold)) }
            }
            .font(.subheadline).padding(.horizontal, 16).padding(.vertical, 10).background(Theme.agentBG)
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        bubble(ChatTurn(source: .model, text: intro?.intro ?? ""), footer: false)
                        ForEach(turns) { t in bubble(t) }
                        if !busy {
                            SectionTitle(text: "Try asking").padding(.top, 8)
                            FlowLayout {
                                ForEach(intro?.suggestions ?? [], id: \.self) { s in
                                    Button(s) { send(s) }.font(.subheadline.weight(.semibold)).foregroundStyle(Theme.agent)
                                        .padding(.horizontal, 10).padding(.vertical, 7).overlay(Rectangle().stroke(Theme.gold))
                                }
                            }
                        }
                        Color.clear.frame(height: 1).id("end")
                    }
                    .padding(16)
                }
                .scrollDismissesKeyboard(.interactively)
                .onTapGesture { focused = false }
                .onChange(of: turns) { withAnimation { proxy.scrollTo("end", anchor: .bottom) } }
            }
            VStack(spacing: 6) {
                HStack(spacing: 8) {
                    TextField(playerId == nil ? "Ask about your team…" : "Ask about her…", text: $input, axis: .vertical)
                        .lineLimit(1...4).padding(10).overlay(Rectangle().stroke(focused ? Theme.green : Theme.line)).focused($focused)
                        .onSubmit { send(input) }
                    Button { send(input) } label: { Image(systemName: "arrow.up").font(.headline).frame(width: 42, height: 42).foregroundStyle(Theme.green).background(Theme.gold) }
                        .disabled(busy || input.trimmingCharacters(in: .whitespaces).isEmpty)
                        .accessibilityLabel("Send")
                }
                Text("Qwen4 on a private server answers from this sample data. If it’s not reachable, simple rules answer.")
                    .font(.caption2).foregroundStyle(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(12).background(.white)
        }
        .background(Theme.paper)
        .background {
            // Ctrl+L clears the chat from a hardware keyboard, like a terminal.
            Button("Clear chat") { model.chats[key] = nil }
                .keyboardShortcut("l", modifiers: .control).opacity(0).accessibilityHidden(true)
        }
        .onAppear {
            if embedded, turns.isEmpty, let q = UserDefaults.standard.string(forKey: "demoAsk") { send(q) }
            if embedded, UserDefaults.standard.bool(forKey: "demoFocus") { focused = true }
        }
        .navigationTitle("SmartData Agent")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Theme.green, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .toolbar {
            if focused {
                ToolbarItem(placement: .topBarLeading) {
                    Button { focused = false } label: { Image(systemName: "keyboard.chevron.compact.down") }
                        .accessibilityLabel("Hide keyboard")
                }
            }
            if !embedded { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
            else { ToolbarItem(placement: .topBarTrailing) { TeamMenu() } }
        }
    }

    @ViewBuilder
    private func bubble(_ t: ChatTurn, footer: Bool = true) -> some View {
        if t.source == .user {
            Text(t.text).foregroundStyle(.white).padding(12).background(Theme.green)
                .frame(maxWidth: .infinity, alignment: .trailing).padding(.leading, 40)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                if t.source == .pending && t.text.isEmpty {
                    HStack(spacing: 8) { ProgressView(); Text("Thinking…").foregroundStyle(Theme.muted) }
                } else {
                    MarkdownText(text: t.text).font(.subheadline)
                }
                if footer && t.source == .model { Text("✦ Qwen4 · private server").font(.caption2).foregroundStyle(Theme.muted) }
                if footer && t.source == .rules { Text("Offline answer: the live model is not reachable, so this comes from simple rules.").font(.caption2).foregroundStyle(Theme.muted) }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.agentBG).overlay(Rectangle().stroke(Theme.gold.opacity(0.5)))
            .padding(.trailing, 24)
        }
    }

    private func send(_ raw: String) {
        let question = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !question.isEmpty, !busy else { return }
        input = ""; busy = true
        let history = turns.filter { $0.source != .pending }.map { ChatMessage(role: $0.source == .user ? "user" : "assistant", content: $0.text) }
        let historyJSON = String(data: (try? JSONEncoder().encode(history)) ?? Data("[]".utf8), encoding: .utf8) ?? "[]"
        guard let ask: AskResult = model.engine.call("ask", [model.teamId, playerId ?? "", historyJSON, question]) else { busy = false; return }
        // A player named in the question becomes the chat's context, as on the website.
        if ask.playerId != playerId { playerId = ask.playerId }
        let k = key
        model.chats[k, default: []].append(ChatTurn(source: .user, text: question))
        let pending = ChatTurn(source: .pending, text: "")
        model.chats[k, default: []].append(pending)
        let update: (ChatTurn.Source, String) -> Void = { source, text in
            if let i = model.chats[k]?.firstIndex(where: { $0.id == pending.id }) { model.chats[k]?[i].source = source; model.chats[k]?[i].text = text }
        }
        Task {
            do {
                for try await text in LLMClient.stream(ask.messages) { update(.pending, text) }
                if let i = model.chats[k]?.firstIndex(where: { $0.id == pending.id }) { model.chats[k]?[i].source = .model }
            } catch {
                print("Live model not reachable:", error)
                update(.rules, ask.fallback)
            }
            busy = false
        }
    }
}

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @AppStorage("llm.base") private var base = LLMSettings.defaultBase
    @AppStorage("llm.model") private var modelName = LLMSettings.defaultModel
    @AppStorage("llm.enabled") private var enabled = true
    @State private var status: String?
    @State private var checking = false
    @State private var confirmReset = false

    var body: some View {
        Form {
            Section {
                Toggle("Use the live model", isOn: $enabled)
                LabeledContent("Server") { TextField("https://…/v1", text: $base).multilineTextAlignment(.trailing).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL) }
                LabeledContent("Model") { TextField("Model", text: $modelName).multilineTextAlignment(.trailing).textInputAutocapitalization(.never).autocorrectionDisabled() }
                Button {
                    checking = true; status = nil
                    Task {
                        do {
                            let models = try await LLMClient.check()
                            status = models.contains(LLMClient.model) ? "Connected. \(LLMClient.model) is ready." : "Connected, but \(LLMClient.model) is not on the server. It has: \(models.joined(separator: ", "))."
                        } catch { status = "Not reachable. Connect this device to the tailnet (Tailscale app) and try again." }
                        checking = false
                    }
                } label: { HStack { Text("Test connection"); if checking { Spacer(); ProgressView() } } }
                if let status { Text(status).font(.footnote).foregroundStyle(status.hasPrefix("Connected.") ? Theme.good : Theme.red) }
                Button("Use defaults") { base = LLMSettings.defaultBase; modelName = LLMSettings.defaultModel; enabled = true }
            } header: { Text("Agent model") } footer: {
                Text("Qwen4 runs in oMLX on the “mbp” Mac. Tailscale shares it on the tailnet only. The Agent sends the athlete’s or team’s numbers with each question; data an athlete does not share is not sent.")
            }
            Section("Demo") {
                LabeledContent("Demo date", value: model.meta?.today ?? "")
                LabeledContent("Flags", value: model.meta?.windowNote ?? "")
                Button("Reset demo data", role: .destructive) { confirmReset = true }
                Button("Log out") { model.signedIn = false }
            }
            Section("Signed in") {
                VStack(alignment: .leading) { Text("Grace DiCicco").bold(); Text("Strength & conditioning coach · UVM Women’s Soccer").font(.caption).foregroundStyle(Theme.muted) }
            }
        }
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Theme.green, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .confirmationDialog("Reset all demo plans, notes and reviews on this device?", isPresented: $confirmReset, titleVisibility: .visible) {
            Button("Reset", role: .destructive) { model.engine.run("reset"); model.chats = [:]; model.changed("Demo data reset.") }
        }
    }
}
