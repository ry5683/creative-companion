/**
 * Switches for features that are off unless this installation turns them
 * on in .env.local. The tester build leaves both off, so real client
 * material stays on the Mac and testing tools stay out of sight.
 * Read on the server at request time, never baked into the browser.
 */

/** Cloud transcription (ElevenLabs). Off until its retention and training terms are confirmed. */
export function cloudTranscriptionAllowed(): boolean {
  return process.env.CC_CLOUD_TRANSCRIPTION === "on";
}

/** Development tools such as fictional creator profiles. */
export function testingToolsEnabled(): boolean {
  return process.env.CC_TESTING_TOOLS === "on";
}
