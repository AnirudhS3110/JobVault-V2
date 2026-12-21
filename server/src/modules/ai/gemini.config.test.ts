import { describe, expect, it } from 'vitest';
import { loadGeminiModels } from './gemini.config.js';

describe('loadGeminiModels', () => {
  it('is empty without a primary model', () => {
    expect(loadGeminiModels({})).toEqual([]);
    expect(loadGeminiModels({ GEMINI_MODEL_PRIMARY: '  ', GEMINI_MODEL_FALLBACK: 'b' })).toEqual([]);
  });

  it('returns the models in order', () => {
    expect(loadGeminiModels({ GEMINI_MODEL_PRIMARY: ' a ', GEMINI_MODEL_FALLBACK: 'b' })).toEqual(['a', 'b']);
  });

  it('works without a fallback and ignores a fallback equal to the primary', () => {
    expect(loadGeminiModels({ GEMINI_MODEL_PRIMARY: 'a' })).toEqual(['a']);
    expect(loadGeminiModels({ GEMINI_MODEL_PRIMARY: 'a', GEMINI_MODEL_FALLBACK: 'a' })).toEqual(['a']);
  });
});
