/**
 * The Gemini models to use, primary first, then the fallback if one is configured. Empty when no
 * primary model is set. The API key is not a setting: each user brings their own
 * (modules/ai-keys).
 */
export function loadGeminiModels(source: Record<string, string | undefined>): string[] {
  const primary = source.GEMINI_MODEL_PRIMARY?.trim() ?? '';
  const fallback = source.GEMINI_MODEL_FALLBACK?.trim() ?? '';
  if (primary === '') {
    return [];
  }
  return fallback !== '' && fallback !== primary ? [primary, fallback] : [primary];
}
