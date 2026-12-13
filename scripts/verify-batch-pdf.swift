import Foundation
import PDFKit

for path in CommandLine.arguments.dropFirst() {
    guard let pdf = PDFDocument(url: URL(fileURLWithPath: path)), pdf.pageCount == 4 else {
        fatalError("Expected overview + 3 rows in \(path)")
    }
    let expected = ["Structure overview", "中文样本甲", "错误样本", "中文样本丙"]
    for (index, title) in expected.enumerated() {
        let actual = pdf.page(at: index)?.string ?? ""
        let compact: (String) -> String = { $0.filter { !$0.isWhitespace } }
        guard compact(actual).contains(compact(title)) else {
            fatalError("Missing extractable title \(title) on page \(index + 1) of \(path)")
        }
    }
    guard pdf.page(at: 1)?.string?.contains("VHH.a(1)") == true,
          pdf.page(at: 2)?.string?.contains("VH-CH1|VG-CG") == true,
          pdf.page(at: 2)?.string?.contains("Unsupported domain type: VG") == false,
          pdf.page(at: 2)?.string?.contains("error") == true else {
        fatalError("Missing structure text or row status in \(path)")
    }
    let links = pdf.page(at: 0)?.annotations.filter { $0.type == "Link" } ?? []
    let pages = Set(links.compactMap { annotation -> Int? in
        let destination = annotation.destination ?? (annotation.action as? PDFActionGoTo)?.destination
        return destination?.page.map { pdf.index(for: $0) }
    })
    guard pages == [1, 2, 3] else { fatalError("Overview destinations were \(pages) in \(path)") }
    print("\(path): four pages, ordered extractable Chinese IDs, row status and working overview destinations")
}
