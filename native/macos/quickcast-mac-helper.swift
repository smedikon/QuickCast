import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

func jsonLine(_ dict: [String: Any]) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: dict, options: []),
          let str = String(data: data, encoding: .utf8) else {
        return "{}"
    }
    return str
}

func emit(_ dict: [String: Any]) {
    print(jsonLine(dict))
    fflush(stdout)
}

func primaryScreenHeight() -> CGFloat {
    if let main = NSScreen.screens.first {
        return main.frame.height
    }
    return CGDisplayBounds(CGMainDisplayID()).height
}

func formatKeyEvent(_ event: NSEvent) -> String? {
    let flags = event.modifierFlags
    var prefix = ""
    if flags.contains(.control) { prefix += "⌃" }
    if flags.contains(.option) { prefix += "⌥" }
    if flags.contains(.shift) { prefix += "⇧" }
    if flags.contains(.command) { prefix += "⌘" }

    let specialMap: [UInt16: String] = [
        36: "⏎",
        48: "⇥",
        49: "Space",
        51: "⌫",
        53: "⎋",
        76: "⌤",
        117: "⌦",
        123: "←",
        124: "→",
        125: "↓",
        126: "↑",
        115: "↖",
        119: "↘",
        116: "⇞",
        121: "⇟"
    ]

    if let special = specialMap[event.keyCode] {
        // Only show plain Space if paired with a modifier so typing normal prose isn't noisy,
        // unless modifiers are held or it's an action key.
        if event.keyCode == 49 && prefix.isEmpty {
            return nil
        }
        return prefix + special
    }

    // Function keys
    let fnMap: [UInt16: String] = [
        122: "F1", 120: "F2", 99: "F3", 118: "F4", 96: "F5", 97: "F6",
        98: "F7", 100: "F8", 101: "F9", 109: "F10", 103: "F11", 111: "F12"
    ]
    if let fn = fnMap[event.keyCode] {
        return prefix + fn
    }

    guard let raw = event.charactersIgnoringModifiers, !raw.isEmpty else {
        return nil
    }
    let ch = raw.uppercased()
    // Show modified shortcuts (Cmd+S, Ctrl+C, etc.) and ignore unmodified single character typing
    if !prefix.isEmpty && (flags.contains(.command) || flags.contains(.control) || flags.contains(.option)) {
        return prefix + ch
    }
    return nil
}

let args = CommandLine.arguments
let command = args.count > 1 ? args[1] : ""

switch command {
case "copy-file":
    guard args.count >= 3 else {
        fputs("Missing file path\n", stderr)
        exit(2)
    }
    let filePath = args[2]
    guard FileManager.default.fileExists(atPath: filePath) else {
        fputs("File does not exist: \(filePath)\n", stderr)
        exit(3)
    }
    let fileURL = URL(fileURLWithPath: filePath).standardizedFileURL as NSURL
    let pb = NSPasteboard.general
    pb.clearContents()
    let ok = pb.writeObjects([fileURL])
    emit(["ok": ok, "path": filePath])
    exit(ok ? 0 : 1)

case "check-screen":
    let granted = CGPreflightScreenCaptureAccess()
    emit(["preflight": granted])
    exit(0)

case "request-screen":
    let granted = CGRequestScreenCaptureAccess()
    emit(["preflight": granted])
    exit(0)

case "window-info":
    guard args.count >= 3, let winId = UInt32(args[2]) else {
        emit(["exists": false])
        exit(0)
    }
    let list = CGWindowListCopyWindowInfo([.optionIncludingWindow], CGWindowID(winId)) as? [[String: Any]]
    guard let info = list?.first else {
        emit(["exists": false])
        exit(0)
    }
    let bounds = info[kCGWindowBounds as String] as? [String: Any] ?? [:]
    let x = (bounds["X"] as? NSNumber)?.doubleValue ?? 0
    let y = (bounds["Y"] as? NSNumber)?.doubleValue ?? 0
    let w = (bounds["Width"] as? NSNumber)?.doubleValue ?? 0
    let h = (bounds["Height"] as? NSNumber)?.doubleValue ?? 0
    let onScreen = (info[kCGWindowIsOnscreen as String] as? NSNumber)?.boolValue ?? false
    let ownerPid = (info[kCGWindowOwnerPID as String] as? NSNumber)?.intValue ?? 0
    let runningApp = ownerPid > 0 ? NSRunningApplication(processIdentifier: pid_t(ownerPid)) : nil
    let ownerName = (info[kCGWindowOwnerName as String] as? String) ?? runningApp?.localizedName ?? ""
    let bundleId = runningApp?.bundleIdentifier ?? ""
    let title = info[kCGWindowName as String] as? String ?? ""
    emit([
        "exists": w > 1 && h > 1,
        "isOnScreen": onScreen,
        "x": x,
        "y": y,
        "width": w,
        "height": h,
        "ownerName": ownerName,
        "ownerPid": ownerPid,
        "bundleId": bundleId,
        "title": title
    ])
    exit(0)

case "list-windows":
    let myPid = Int(ProcessInfo.processInfo.processIdentifier)
    var iconCache: [Int: String] = [:]
    var appCache: [Int: NSRunningApplication?] = [:]

    func runningAppFor(_ pid: Int) -> NSRunningApplication? {
        if let cached = appCache[pid] { return cached }
        let found = pid > 0 ? NSRunningApplication(processIdentifier: pid_t(pid)) : nil
        appCache[pid] = found
        return found
    }

    func iconDataUrlFor(_ pid: Int, isOnScreen: Bool) -> String {
        if let cached = iconCache[pid] { return cached }
        guard let app = runningAppFor(pid) else {
            iconCache[pid] = ""
            return ""
        }
        if app.activationPolicy == .prohibited && !isOnScreen {
            iconCache[pid] = ""
            return ""
        }
        guard let url = app.bundleURL else {
            iconCache[pid] = ""
            return ""
        }
        let icon = app.icon ?? NSWorkspace.shared.icon(forFile: url.path)
        var proposed = NSRect(x: 0, y: 0, width: 32, height: 32)
        guard let cgImg = icon.cgImage(forProposedRect: &proposed, context: nil, hints: nil),
              let cs = CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(
                  data: nil,
                  width: 32,
                  height: 32,
                  bitsPerComponent: 8,
                  bytesPerRow: 32 * 4,
                  space: cs,
                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            iconCache[pid] = ""
            return ""
        }
        ctx.interpolationQuality = .high
        ctx.clear(CGRect(x: 0, y: 0, width: 32, height: 32))
        ctx.draw(cgImg, in: CGRect(x: 0, y: 0, width: 32, height: 32))
        guard let scaled = ctx.makeImage(),
              let mutableData = CFDataCreateMutable(nil, 0),
              let dest = CGImageDestinationCreateWithData(mutableData, UTType.png.identifier as CFString, 1, nil) else {
            iconCache[pid] = ""
            return ""
        }
        CGImageDestinationAddImage(dest, scaled, nil)
        guard CGImageDestinationFinalize(dest) else {
            iconCache[pid] = ""
            return ""
        }
        let pngData = mutableData as Data
        let dataUrl = "data:image/png;base64," + pngData.base64EncodedString()
        iconCache[pid] = dataUrl
        return dataUrl
    }

    var windows: [[String: Any]] = []
    if let list = CGWindowListCopyWindowInfo([.excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] {
        for info in list {
            let pid = (info[kCGWindowOwnerPID as String] as? NSNumber)?.intValue ?? 0
            let layer = (info[kCGWindowLayer as String] as? NSNumber)?.intValue ?? 0
            let alpha = (info[kCGWindowAlpha as String] as? NSNumber)?.doubleValue ?? 1.0
            // Include normal (0), floating/always-on-top (3), and modal panel (8) windows;
            // exclude desktop elements (<0), Dock (20), MenuBar (24), Status (25), and overlays.
            if pid == myPid || layer < 0 || layer > 8 || alpha <= 0.01 { continue }
            guard let wid = (info[kCGWindowNumber as String] as? NSNumber)?.uint32Value, wid > 0 else { continue }
            let bounds = info[kCGWindowBounds as String] as? [String: Any] ?? [:]
            let x = (bounds["X"] as? NSNumber)?.doubleValue ?? 0
            let y = (bounds["Y"] as? NSNumber)?.doubleValue ?? 0
            let w = (bounds["Width"] as? NSNumber)?.doubleValue ?? 0
            let h = (bounds["Height"] as? NSNumber)?.doubleValue ?? 0
            if w < 2 || h < 2 { continue }
            let onScreen = (info[kCGWindowIsOnscreen as String] as? NSNumber)?.boolValue ?? false
            let runningApp = runningAppFor(pid)
            let ownerName = (info[kCGWindowOwnerName as String] as? String) ?? runningApp?.localizedName ?? ""
            let bundleId = runningApp?.bundleIdentifier ?? ""
            let title = info[kCGWindowName as String] as? String ?? ""
            let iconUrl = iconDataUrlFor(pid, isOnScreen: onScreen)
            windows.append([
                "windowId": String(wid),
                "ownerName": ownerName,
                "ownerPid": pid,
                "bundleId": bundleId,
                "title": title,
                "isOnScreen": onScreen,
                "x": x,
                "y": y,
                "width": w,
                "height": h,
                "appIconDataUrl": iconUrl
            ])
        }
    }
    emit(["windows": windows])
    exit(0)

case "monitor-input":
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)

    let axTrusted = AXIsProcessTrusted()
    emit(["type": "status", "axTrusted": axTrusted])

    if axTrusted {
        NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown]) { event in
            let loc = NSEvent.mouseLocation
            let screenH = primaryScreenHeight()
            let topLeftY = screenH - loc.y
            let btn: Int
            switch event.type {
            case .leftMouseDown: btn = 0
            case .rightMouseDown: btn = 2
            default: btn = 1
            }
            emit([
                "type": "click",
                "x": loc.x,
                "y": topLeftY,
                "button": btn,
                "ts": Int64(Date().timeIntervalSince1970 * 1000)
            ])
        }

        NSEvent.addGlobalMonitorForEvents(matching: [.keyDown]) { event in
            if let label = formatKeyEvent(event) {
                emit([
                    "type": "key",
                    "label": label,
                    "ts": Int64(Date().timeIntervalSince1970 * 1000)
                ])
            }
        }
    }

    // Exit cleanly if stdin closes (parent process terminated)
    DispatchQueue.global(qos: .utility).async {
        while true {
            let data = FileHandle.standardInput.availableData
            if data.isEmpty {
                DispatchQueue.main.async {
                    app.terminate(nil)
                }
                break
            }
        }
    }

    app.run()

case "click-context":
    let x = args.count >= 3 ? (Double(args[2]) ?? 0) : 0
    let y = args.count >= 4 ? (Double(args[3]) ?? 0) : 0
    let front = NSWorkspace.shared.frontmostApplication
    var appName = front?.localizedName ?? ""
    var ownerPid = Int(front?.processIdentifier ?? 0)
    var windowTitle = ""
    let myPid = Int(ProcessInfo.processInfo.processIdentifier)

    if let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] {
        for info in list {
            let pid = (info[kCGWindowOwnerPID as String] as? NSNumber)?.intValue ?? 0
            let layer = (info[kCGWindowLayer as String] as? NSNumber)?.intValue ?? 0
            if pid == myPid || layer != 0 { continue }
            let bounds = info[kCGWindowBounds as String] as? [String: Any] ?? [:]
            let bx = (bounds["X"] as? NSNumber)?.doubleValue ?? 0
            let by = (bounds["Y"] as? NSNumber)?.doubleValue ?? 0
            let bw = (bounds["Width"] as? NSNumber)?.doubleValue ?? 0
            let bh = (bounds["Height"] as? NSNumber)?.doubleValue ?? 0
            if bw > 1 && bh > 1 && x >= bx && x <= bx + bw && y >= by && y <= by + bh {
                if let owner = info[kCGWindowOwnerName as String] as? String, !owner.isEmpty {
                    appName = owner
                }
                ownerPid = pid
                windowTitle = info[kCGWindowName as String] as? String ?? ""
                break
            }
        }
    }

    var elementLabel: Any = NSNull()
    var isPasswordField = false
    var fieldBounds: Any = NSNull()

    if AXIsProcessTrusted() {
        let sysWide = AXUIElementCreateSystemWide()
        var elRef: AXUIElement?
        let err = AXUIElementCopyElementAtPosition(sysWide, Float(x), Float(y), &elRef)
        if err == .success, let el = elRef {
            func axStr(_ attr: String) -> String? {
                var val: CFTypeRef?
                guard AXUIElementCopyAttributeValue(el, attr as CFString, &val) == .success, let v = val else { return nil }
                if let s = v as? String, !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    return s.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                return nil
            }
            let subrole = axStr(kAXSubroleAttribute as String) ?? ""
            let role = axStr(kAXRoleAttribute as String) ?? ""
            let titleAttr = axStr(kAXTitleAttribute as String)
            let descAttr = axStr(kAXDescriptionAttribute as String)
            let placeholderAttr = axStr(kAXPlaceholderValueAttribute as String)
            let label = titleAttr ?? descAttr ?? placeholderAttr

            if subrole == "AXSecureTextField" || (label?.localizedCaseInsensitiveContains("password") == true && role == "AXTextField") {
                isPasswordField = true
            }
            if let lbl = label {
                elementLabel = String(lbl.prefix(120))
            } else if !isPasswordField, let valStr = axStr(kAXValueAttribute as String), valStr.count <= 60 {
                elementLabel = valStr
            }

            var posRef: CFTypeRef?
            var sizeRef: CFTypeRef?
            if AXUIElementCopyAttributeValue(el, kAXPositionAttribute as String as CFString, &posRef) == .success,
               AXUIElementCopyAttributeValue(el, kAXSizeAttribute as String as CFString, &sizeRef) == .success,
               let pVal = posRef, let sVal = sizeRef,
               CFGetTypeID(pVal) == AXValueGetTypeID(),
               CFGetTypeID(sVal) == AXValueGetTypeID() {
                var pt = CGPoint.zero
                var sz = CGSize.zero
                if AXValueGetValue(pVal as! AXValue, .cgPoint, &pt),
                   AXValueGetValue(sVal as! AXValue, .cgSize, &sz),
                   sz.width > 1 && sz.height > 1 {
                    fieldBounds = ["x": pt.x, "y": pt.y, "width": sz.width, "height": sz.height]
                }
            }
        }
    }

    emit([
        "appName": appName,
        "windowTitle": windowTitle,
        "ownerPid": ownerPid,
        "elementLabel": elementLabel,
        "isPasswordField": isPasswordField,
        "fieldBounds": fieldBounds
    ])
    exit(0)

default:
    fputs("Unknown command: \(command)\n", stderr)
    exit(1)
}
