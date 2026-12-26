import Foundation
import SwiftData
import SwiftUI
import UniformTypeIdentifiers

struct LibraryJSONDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }

    var data: Data

    init(data: Data = Data()) {
        self.data = data
    }

    init(configuration: ReadConfiguration) throws {
        guard let contents = configuration.file.regularFileContents else {
            throw LibraryInterchangeError.unreadableDocument
        }
        data = contents
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

struct LibraryImportSummary: Equatable {
    let promptCount: Int
    let collectionCount: Int
}

struct LibraryImportPreview: Equatable {
    let data: Data
    let summary: LibraryImportSummary
}

enum LibraryInterchangeError: LocalizedError, Equatable {
    case unreadableDocument
    case fileTooLarge(Int)
    case invalidRoot
    case missingLibrary
    case invalidEntry(Int)
    case invalidID(Int)
    case duplicateID(String)
    case emptyPrompt(Int)

    var errorDescription: String? {
        switch self {
        case .unreadableDocument:
            "The selected file could not be read."
        case let .fileTooLarge(limit):
            "The selected file is too large. The limit is \(limit / 1_048_576) MB."
        case .invalidRoot:
            "The selected file is not valid Prompt Lab JSON."
        case .missingLibrary:
            "The selected file does not contain a prompt library."
        case let .invalidEntry(index):
            "Library entry \(index + 1) is not a JSON object."
        case let .invalidID(index):
            "Library entry \(index + 1) has an invalid prompt ID."
        case let .duplicateID(id):
            "The library contains the duplicate prompt ID \(id)."
        case let .emptyPrompt(index):
            "Library entry \(index + 1) has no prompt content."
        }
    }
}

@MainActor
enum LibraryInterchange {
    static let maxImportBytes = 50 * 1_048_576

    /// Reads a chosen file without loading more than the limit into memory.
    /// The size on disk is checked first. The read is bounded too, because some
    /// file providers do not report a size.
    static func readFile(at url: URL, limit: Int = maxImportBytes) throws -> Data {
        if let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > limit {
            throw LibraryInterchangeError.fileTooLarge(limit)
        }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        let data = try handle.read(upToCount: limit + 1) ?? Data()
        guard data.count <= limit else { throw LibraryInterchangeError.fileTooLarge(limit) }
        return data
    }

    static func previewData(_ data: Data) throws -> LibraryImportPreview {
        let decoded = try decode(data)
        return LibraryImportPreview(
            data: data,
            summary: LibraryImportSummary(
                promptCount: decoded.entries.count,
                collectionCount: decoded.collectionCount
            )
        )
    }

    static func importPreview(
        _ preview: LibraryImportPreview,
        into modelContext: ModelContext
    ) throws -> LibraryImportSummary {
        try importData(preview.data, into: modelContext)
    }

    static func importData(_ data: Data, into modelContext: ModelContext) throws -> LibraryImportSummary {
        let decoded = try decode(data)

        do {
            try modelContext.fetch(FetchDescriptor<PromptEntry>()).forEach(modelContext.delete)
            try modelContext.fetch(FetchDescriptor<LibraryMetadata>()).forEach(modelContext.delete)
            decoded.entries.forEach(modelContext.insert)
            modelContext.insert(LibraryMetadata(rawDocument: data))
            try modelContext.save()
        } catch {
            modelContext.rollback()
            throw error
        }

        return LibraryImportSummary(
            promptCount: decoded.entries.count,
            collectionCount: decoded.collectionCount
        )
    }

    private static func decode(_ data: Data) throws -> (entries: [PromptEntry], collectionCount: Int) {
        let root: Any
        do {
            root = try JSONSerialization.jsonObject(with: data)
        } catch {
            throw LibraryInterchangeError.invalidRoot
        }

        let rawEntries: [Any]
        let collectionCount: Int
        if let envelope = root as? [String: Any] {
            guard let library = envelope["library"] as? [Any] else {
                throw LibraryInterchangeError.missingLibrary
            }
            rawEntries = library
            collectionCount = (envelope["collections"] as? [Any] ?? []).count
        } else if let library = root as? [Any] {
            rawEntries = library
            collectionCount = 0
        } else {
            throw LibraryInterchangeError.invalidRoot
        }

        var seenIDs = Set<String>()
        let prepared: [PromptEntry] = try rawEntries.enumerated().map { index, rawEntry in
            guard let object = rawEntry as? [String: Any], JSONSerialization.isValidJSONObject(object) else {
                throw LibraryInterchangeError.invalidEntry(index)
            }
            let original = ["original", "prompt", "content", "enhanced"]
                .map { string(object[$0]) }.first { !$0.isEmpty } ?? ""
            let enhanced = ["enhanced", "prompt", "content", "original"]
                .map { string(object[$0]) }.first { !$0.isEmpty } ?? ""
            guard !enhanced.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                throw LibraryInterchangeError.emptyPrompt(index)
            }
            if let rawID = object["id"], !(rawID is NSNull), !(rawID is String) {
                throw LibraryInterchangeError.invalidID(index)
            }
            let id = string(object["id"]).isEmpty ? UUID().uuidString : string(object["id"])
            guard seenIDs.insert(id).inserted else {
                throw LibraryInterchangeError.duplicateID(id)
            }
            let title = string(object["title"]).trimmingCharacters(in: .whitespacesAndNewlines)
            let createdAt = parseDate(string(object["createdAt"])) ?? .now
            let rawJSON = try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
            return PromptEntry(
                id: id,
                title: title.isEmpty ? "Untitled Prompt" : title,
                original: original,
                enhanced: enhanced,
                notes: string(object["notes"]).isEmpty ? string(object["description"]) : string(object["notes"]),
                variants: variants(object["variants"]),
                tags: strings(object["tags"]),
                createdAt: createdAt,
                updatedAt: parseDate(string(object["updatedAt"]))
                    ?? parseDate(string(object["updated_at"])) ?? createdAt,
                rawJSON: rawJSON,
                sourceIndex: index,
                isDirty: false
            )
        }
        return (prepared, collectionCount)
    }

    static func exportData(from modelContext: ModelContext) throws -> Data {
        let descriptor = FetchDescriptor<PromptEntry>(sortBy: [SortDescriptor(\.sourceIndex)])
        let entries = try modelContext.fetch(descriptor)
        let metadata = try modelContext.fetch(FetchDescriptor<LibraryMetadata>()).first

        if let metadata, canReturnOriginal(metadata.rawDocument, entries: entries) {
            return metadata.rawDocument
        }

        var envelope = decodedEnvelope(metadata?.rawDocument) ?? [
            "version": "1.7.0",
            "schemaVersion": 1,
            "exportedAt": ISO8601DateFormatter().string(from: .now),
            "collections": [],
        ]
        envelope["library"] = try entries.map(exportObject)
        envelope["count"] = entries.count
        return try JSONSerialization.data(
            withJSONObject: envelope,
            options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        )
    }

    private static func canReturnOriginal(_ data: Data, entries: [PromptEntry]) -> Bool {
        guard !data.isEmpty,
              entries.allSatisfy({ !$0.isDirty }),
              let root = try? JSONSerialization.jsonObject(with: data) else {
            return false
        }
        let originalEntries: [Any]
        if let envelope = root as? [String: Any], let library = envelope["library"] as? [Any] {
            originalEntries = library
        } else if let library = root as? [Any] {
            originalEntries = library
        } else {
            return false
        }
        let originalIDs = originalEntries.compactMap { ($0 as? [String: Any])?["id"] as? String }
        return originalEntries.count == entries.count && originalIDs == entries.map(\.id)
    }

    private static func decodedEnvelope(_ data: Data?) -> [String: Any]? {
        guard let data, !data.isEmpty,
              let object = try? JSONSerialization.jsonObject(with: data),
              let envelope = object as? [String: Any] else {
            return nil
        }
        return envelope
    }

    static func recordContentRevision(of entry: PromptEntry) throws {
        let previous = decodedEnvelope(entry.rawJSON) ?? [:]
        var current = try exportObject(entry)
        let contentFields = ["original", "enhanced", "variants", "notes"]
        let previousContent: [String: Any] = [
            "original": ["original", "prompt", "content", "enhanced"]
                .map { string(previous[$0]) }.first { !$0.isEmpty } ?? "",
            "enhanced": ["enhanced", "prompt", "content", "original"]
                .map { string(previous[$0]) }.first { !$0.isEmpty } ?? "",
            "notes": string(previous["notes"]).isEmpty ? string(previous["description"]) : string(previous["notes"]),
            "variants": variants(previous["variants"]).map { ["label": $0.label, "content": $0.content] },
        ]
        let changed = contentFields.contains { key in
            !NSDictionary(dictionary: [key: previousContent[key] ?? NSNull()])
                .isEqual(to: [key: current[key] ?? NSNull()])
        }
        let versionID = string(previous["currentVersionId"])
        if changed, !versionID.isEmpty {
            var versions = previous["versions"] as? [[String: Any]] ?? []
            var snapshot = previousContent
            snapshot["resultMeta"] = previous["resultMeta"]
            snapshot["id"] = versionID
            snapshot["savedAt"] = previous["updatedAt"] ?? previous["updated_at"] ?? previous["createdAt"]
            snapshot["source"] = "manual_save"
            snapshot["changeNote"] = "Edited in the native app"
            if !versions.contains(where: { $0["id"] as? String == versionID }) {
                versions.append(snapshot)
            }
            current["versions"] = Array(versions.suffix(25))
        }
        if versionID.isEmpty || changed { current["currentVersionId"] = UUID().uuidString }
        entry.rawJSON = try JSONSerialization.data(withJSONObject: current, options: [.sortedKeys])
    }

    private static func exportObject(_ entry: PromptEntry) throws -> [String: Any] {
        var object: [String: Any] = [:]
        if !entry.rawJSON.isEmpty,
           let raw = try? JSONSerialization.jsonObject(with: entry.rawJSON) as? [String: Any] {
            object = raw
        }
        if !entry.isDirty, object["id"] as? String == entry.id {
            return object
        }
        object["id"] = entry.id
        object["title"] = entry.title
        object["original"] = entry.original
        object["enhanced"] = entry.enhanced
        object["notes"] = entry.notes
        object["variants"] = entry.variants.map { ["label": $0.label, "content": $0.content] }
        object["tags"] = entry.tags
        // Earlier imports fell back to now for fractional timestamps. The raw
        // source retains the immutable creation date even after a native edit.
        let createdAt = parseDate(string(object["createdAt"])) ?? entry.createdAt
        object["createdAt"] = formatDate(createdAt)
        object["updatedAt"] = formatDate(entry.updatedAt)
        if object["updated_at"] != nil { object["updated_at"] = object["updatedAt"] }
        return object
    }

    private static func string(_ value: Any?) -> String {
        value as? String ?? ""
    }

    private static func strings(_ value: Any?) -> [String] {
        (value as? [Any] ?? []).compactMap { $0 as? String }
    }

    private static func variants(_ value: Any?) -> [PromptVariant] {
        (value as? [Any] ?? []).compactMap { item in
            guard let object = item as? [String: Any] else { return nil }
            let label = string(object["label"]).trimmingCharacters(in: .whitespacesAndNewlines)
            let content = string(object["content"])
            guard !content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
            return PromptVariant(label: label.isEmpty ? "Variant" : label, content: content)
        }
    }

    private static func parseDate(_ value: String) -> Date? {
        guard !value.isEmpty else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = fractional.date(from: value) { return date }
        return ISO8601DateFormatter().date(from: value)
    }

    private static func formatDate(_ value: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: value)
    }
}
