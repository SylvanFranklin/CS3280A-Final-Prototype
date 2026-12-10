import SwiftUI

@main
struct SmartDataApp: App {
    @State private var model = AppModel()
    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .tint(Theme.green)
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Group {
            if model.signedIn { MainTabs() } else { LoginView() }
        }
        .overlay(alignment: .bottom) {
            if let toast = model.toast {
                Text(toast).font(.subheadline).foregroundStyle(.white)
                    .padding(.horizontal, 16).padding(.vertical, 12)
                    .background(Theme.ink).padding(.bottom, 70).padding(.horizontal, 20)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.easeOut(duration: 0.2), value: model.toast)
    }
}

struct MainTabs: View {
    @Environment(AppModel.self) private var model
    // Launch arguments for demos and screenshots, e.g. -demoTab 2 -demoRoute analysis:amelia-hall
    @State private var tab = UserDefaults.standard.integer(forKey: "demoTab")
    var body: some View {
        TabView(selection: $tab) {
            Tab("Today", systemImage: "square.grid.2x2", value: 0) { Stack(demo: tab == 0) { DashboardView() } }
            Tab("Roster", systemImage: "person.3", value: 1) { Stack(demo: tab == 1) { RosterView() } }
            Tab("Flags", systemImage: "flag", value: 2) { Stack(demo: tab == 2) { FlagsView() } }
            Tab("Agent", systemImage: "sparkles", value: 3) { NavigationStack { ChatView(playerId: nil, embedded: true) } }
            Tab("Settings", systemImage: "gearshape", value: 4) { NavigationStack { SettingsView() } }
        }
    }
}

/// A tab's navigation stack with every SmartData page as a destination.
struct Stack<Root: View>: View {
    @State private var path: [Route]
    let root: Root
    init(demo: Bool = false, @ViewBuilder root: () -> Root) {
        self.root = root()
        _path = State(initialValue: demo ? Stack.demoRoutes() : [])
    }
    static func demoRoutes() -> [Route] {
        guard let s = UserDefaults.standard.string(forKey: "demoRoute") else { return [] }
        return s.split(separator: ",").compactMap { part in
            let bits = part.split(separator: ":").map(String.init)
            switch bits.first {
            case "player": return bits.count > 1 ? .player(bits[1]) : nil
            case "analysis": return bits.count > 1 ? .analysis(bits[1]) : nil
            case "plan": return bits.count > 1 ? .plan(bits[1]) : nil
            case "trend": return bits.count > 2 ? .trend(player: bits[1].isEmpty ? nil : bits[1], key: bits[2]) : nil
            default: return nil
            }
        }
    }
    var body: some View {
        NavigationStack(path: $path) {
            root.navigationDestination(for: Route.self) { route in
                switch route {
                case .player(let id): PlayerView(playerId: id)
                case .trend(let pid, let key): TrendView(playerId: pid, key: key)
                case .analysis(let id): AnalysisView(playerId: id)
                case .plan(let id): PlanView(playerId: id)
                }
            }
        }
    }
}

/// Team switcher for the navigation bar.
struct TeamMenu: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Menu {
            ForEach(model.teams) { t in
                Button { model.teamId = t.id } label: {
                    if t.id == model.teamId { Label(t.label, systemImage: "checkmark") } else { Text(t.label) }
                }
            }
        } label: {
            Text(model.team?.level ?? "Team").font(.subheadline.weight(.bold))
                .padding(.horizontal, 10).padding(.vertical, 4)
                .foregroundStyle(Theme.green).background(Theme.gold)
        }
        .accessibilityLabel("Switch team")
    }
}

struct LoginView: View {
    @Environment(AppModel.self) private var model
    @State private var email = ""
    @State private var password = ""
    @State private var error: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 12) {
                    Text("S").font(.system(size: 24, weight: .bold, design: .serif)).frame(width: 44, height: 44)
                        .foregroundStyle(Theme.green).background(Theme.gold)
                    Text("SmartData").font(.system(size: 26, weight: .bold, design: .serif)).foregroundStyle(.white)
                }
                .padding(.bottom, 24)
                Card {
                    Text("Welcome back").font(.system(.title, design: .serif).weight(.bold))
                    Text("Sign in to SmartData").foregroundStyle(Theme.muted)
                    TextField("Work email", text: $email).textContentType(.emailAddress).keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .padding(12).overlay(Rectangle().stroke(Theme.line))
                    SecureField("Password", text: $password).textContentType(.password)
                        .padding(12).overlay(Rectangle().stroke(Theme.line))
                    if let error { Text(error).font(.footnote).foregroundStyle(Theme.red) }
                    Button("Log in", action: signIn).buttonStyle(PrimaryButtonStyle())
                    Button("Single sign-on (UVM)") { model.signedIn = true }.buttonStyle(SecondaryButtonStyle())
                    Text("Prototype: any valid email and a password of 6 or more characters works. All athlete data is sample data.")
                        .font(.caption).foregroundStyle(Theme.muted)
                }
            }
            .padding(24).padding(.top, 40)
        }
        .background(Theme.green.ignoresSafeArea())
    }
    private func signIn() {
        if email.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) == nil { error = "Enter a valid work email."; return }
        if password.count < 6 { error = "Passwords are at least 6 characters."; return }
        error = nil; model.signedIn = true
    }
}
