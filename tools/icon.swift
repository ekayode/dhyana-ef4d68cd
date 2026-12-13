import AppKit
import CoreText

// Run from the app folder with swift tools/icon.swift.
let sizes = [("icon-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180), ("icon-1024.png", 1024)] // icon-1024: flatten it (no transparency) into ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png
for (name, size) in sizes {
    let image = NSImage(size: NSSize(width: size, height: size), flipped: false) { rect in
        NSColor(srgbRed: 17 / 255.0, green: 16 / 255.0, blue: 15 / 255.0, alpha: 1).setFill()
        rect.fill()
        let glyph = NSAttributedString(string: "d", attributes: [
            .font: NSFont(name: "Georgia-Italic", size: CGFloat(size) * 0.63)!,
            .foregroundColor: NSColor(srgbRed: 0.97, green: 0.96, blue: 0.94, alpha: 1)
        ])
        let line = CTLineCreateWithAttributedString(glyph)
        let ink = CTLineGetBoundsWithOptions(line, .useGlyphPathBounds)
        let context = NSGraphicsContext.current!.cgContext
        context.textPosition = CGPoint(x: rect.midX - ink.midX, y: rect.midY - ink.midY)
        CTLineDraw(line, context)
        return true
    }
    let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
    try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "icons/" + name))
}
