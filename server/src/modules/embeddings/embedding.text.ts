import {
  EMBEDDING_MAX_CHARS,
  EMBEDDING_QUERY_INSTRUCTION,
  type EmbeddingKind,
} from './embedding.config.js';

/** Cuts text to the model's limit without splitting a UTF-16 surrogate pair. */
export function cutEmbeddingText(text: string): string {
  if (text.length <= EMBEDDING_MAX_CHARS) {
    return text;
  }
  const cut = text.slice(0, EMBEDDING_MAX_CHARS);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) {
    return cut.slice(0, -1);
  }
  return cut;
}

/** What is actually sent to the model: PREFERENCES get the BGE query instruction, JOB does not. */
export function prepareEmbeddingInput(kind: EmbeddingKind, text: string): string {
  const cut = cutEmbeddingText(text);
  return kind === 'PREFERENCES' ? `${EMBEDDING_QUERY_INSTRUCTION}${cut}` : cut;
}
