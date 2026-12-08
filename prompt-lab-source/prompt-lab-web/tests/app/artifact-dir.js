// Directory for acceptance screenshots copied out of Playwright runs.
// Defaults to the CI agent artifact folder; set PROMPT_LAB_ARTIFACT_DIR to
// write them elsewhere (for example on machines without /opt access).
export const ARTIFACT_DIR = process.env.PROMPT_LAB_ARTIFACT_DIR || '/opt/cursor/artifacts';
