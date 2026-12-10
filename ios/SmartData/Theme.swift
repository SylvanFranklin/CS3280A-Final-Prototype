import SwiftUI

/// Vermont green and gold, square corners: the same look as the website.
enum Theme {
    static let green = Color(red: 0x15 / 255, green: 0x47 / 255, blue: 0x34 / 255)
    static let gold = Color(red: 1, green: 0xD1 / 255, blue: 0)
    static let agent = Color(red: 0x7A / 255, green: 0x5C / 255, blue: 0)
    static let agentBG = Color(red: 1, green: 0xFB / 255, blue: 0xE6 / 255)
    static let paper = Color(red: 0xF5 / 255, green: 0xF5 / 255, blue: 0xF0 / 255)
    static let ink = Color(red: 0x17 / 255, green: 0x21 / 255, blue: 0x1C / 255)
    static let muted = Color(red: 0x66 / 255, green: 0x6E / 255, blue: 0x80 / 255)
    static let line = Color(red: 0xE5 / 255, green: 0xE8 / 255, blue: 0xED / 255)
    static let red = Color(red: 0xDB / 255, green: 0x3D / 255, blue: 0x3D / 255)
    static let amber = Color(red: 0xE0 / 255, green: 0x6A / 255, blue: 0)
    static let good = Color(red: 0x17 / 255, green: 0x99 / 255, blue: 0x5C / 255)

    static func tone(_ t: String) -> Color {
        switch t {
        case "bad", "red": return red
        case "watch", "amber": return amber
        case "good", "green": return good
        default: return green
        }
    }
    static func concern(_ level: String?) -> Color {
        switch level { case "High": return red; case "Elevated": return amber; default: return muted }
    }
    static func status(_ s: String) -> Color { s == "Full go" ? good : s == "Out" ? red : amber }
    static func likelihood(_ l: String) -> Color { l == "Likely" ? red : l == "Possible" ? amber : muted }
}

struct Chip: View {
    let text: String
    var color: Color = Theme.muted
    var body: some View {
        Text(text).font(.caption.weight(.semibold)).lineLimit(1)
            .padding(.horizontal, 8).padding(.vertical, 4)
            .foregroundStyle(color).background(color.opacity(0.12))
    }
}

struct Card<Content: View>: View {
    var accent: Color? = nil
    var background: Color = .white
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(background)
            .overlay(Rectangle().stroke(Theme.line, lineWidth: 1))
            .overlay(alignment: .leading) { if let accent { Rectangle().fill(accent).frame(width: 4) } }
    }
}

struct SectionTitle: View {
    let text: String
    var body: some View {
        Text(text.uppercased()).font(.caption.weight(.bold)).tracking(0.8).foregroundStyle(Theme.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct Avatar: View {
    let initials: String
    var flagged = false
    var size: CGFloat = 44
    var body: some View {
        Text(initials).font(.system(size: size * 0.36, weight: .bold))
            .frame(width: size, height: size)
            .foregroundStyle(flagged ? Theme.red : Theme.green)
            .background(flagged ? Theme.red.opacity(0.1) : Theme.green.opacity(0.1))
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    var color: Color = Theme.green
    var text: Color = .white
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.weight(.semibold))
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(maxWidth: .infinity)
            .foregroundStyle(text).background(color.opacity(configuration.isPressed ? 0.85 : 1))
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.weight(.semibold))
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(maxWidth: .infinity)
            .foregroundStyle(Theme.ink).background(configuration.isPressed ? Theme.paper : .white)
            .overlay(Rectangle().stroke(Theme.line))
    }
}

extension View {
    func screen() -> some View {
        self.background(Theme.paper.ignoresSafeArea())
            .toolbarBackground(Theme.green, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
    }
}
