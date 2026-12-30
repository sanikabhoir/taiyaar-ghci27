// swift scripts/pdfpages.swift in.pdf outDir : every page as page-N.png (2x)
import PDFKit; import AppKit
let a = CommandLine.arguments, d = PDFDocument(url: URL(fileURLWithPath: a[1]))!
for i in 0..<d.pageCount { let p = d.page(at: i)!, b = p.bounds(for: .mediaBox), w = Int(b.width * 2), h = Int(b.height * 2)
  let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  let c = NSGraphicsContext(bitmapImageRep: r)!.cgContext; c.setFillColor(.white); c.fill(CGRect(x: 0, y: 0, width: w, height: h)); c.scaleBy(x: 2, y: 2); p.draw(with: .mediaBox, to: c)
  try! r.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(a[2])/page-\(i + 1).png")) }
print(d.pageCount)
