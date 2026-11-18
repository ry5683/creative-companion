// Transcribes one audio file on this Mac with Apple's DictationTranscriber,
// the Speech module that accepts custom vocabulary. Nothing leaves the Mac.
//
//   swift apple-dictation.swift <audio file> [term|term|term]
//
// Prints the transcript to standard output. Needs macOS 26 or later. The
// first run may download Apple's English speech model.
//
// Written from Apple's documentation and not compiled before it was
// committed: if it fails to build on your Mac, paste the error back.

import AVFoundation
import Foundation
import Speech

let arguments = CommandLine.arguments
guard arguments.count >= 2 else {
    FileHandle.standardError.write("usage: swift apple-dictation.swift <audio file> [term|term]\n".data(using: .utf8)!)
    exit(2)
}

let fileURL = URL(fileURLWithPath: arguments[1])
let vocabulary = arguments.count >= 3 ? arguments[2].split(separator: "|").map(String.init) : []
let locale = Locale(identifier: "en-US")

do {
    let preset = DictationTranscriber.Preset.progressiveLongDictation
    let transcriber = DictationTranscriber(
        locale: locale,
        contentHints: preset.contentHints,
        transcriptionOptions: preset.transcriptionOptions,
        reportingOptions: preset.reportingOptions,
        attributeOptions: preset.attributeOptions
    )

    if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
        try await request.downloadAndInstall()
    }

    let analyzer = SpeechAnalyzer(modules: [transcriber])
    if !vocabulary.isEmpty {
        // Contextual strings bias the dictation model towards these words.
        let context = AnalysisContext()
        context.contextualStrings = [AnalysisContext.ContextualStringsTag("vocabulary"): vocabulary]
        try await analyzer.setContext(context)
    }

    // The progressive preset also sends preliminary results; keep only final ones.
    async let transcript = transcriber.results.reduce(into: "") { text, result in
        if result.isFinal {
            text += String(result.text.characters)
        }
    }

    let audioFile = try AVAudioFile(forReading: fileURL)
    if let lastSample = try await analyzer.analyzeSequence(from: audioFile) {
        try await analyzer.finalizeAndFinish(through: lastSample)
    } else {
        try? await analyzer.cancelAndFinishNow()
    }

    print(try await transcript.trimmingCharacters(in: .whitespacesAndNewlines))
} catch {
    FileHandle.standardError.write("Apple transcription failed: \(error)\n".data(using: .utf8)!)
    exit(1)
}
