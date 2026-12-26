import patternSpec from '../../../shared/pii-patterns.json' with { type: 'json' };
import { createPiiEngine } from '../../../shared/piiEngineCore.js';

export const { patterns, scanForPII, redactText } = createPiiEngine(patternSpec);
