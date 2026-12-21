import { describe, expect, it } from 'vitest';
import {
  EMBEDDING_MAX_CHARS,
  EMBEDDING_MODEL_ID,
  EMBEDDING_MODEL_REVISION,
  EMBEDDING_QUERY_INSTRUCTION,
} from './embedding.config.js';
import { cutEmbeddingText, prepareEmbeddingInput } from './embedding.text.js';

describe('embedding text', () => {
  it('exposes the pinned model constants without loading the model library', () => {
    expect(EMBEDDING_MODEL_ID).toBe('Snowflake/snowflake-arctic-embed-s');
    expect(EMBEDDING_MODEL_REVISION).toBe('e596f507467533e48a2e17c007f0e1dacc837b33');
    expect(EMBEDDING_MAX_CHARS).toBe(2000);
    expect(EMBEDDING_QUERY_INSTRUCTION).toBe('Represent this sentence for searching relevant passages: ');
  });

  it('cuts text at 2000 characters', () => {
    const text = `${'a'.repeat(1999)}bcdef`;

    expect(cutEmbeddingText(text)).toBe('a'.repeat(1999) + 'b');
    expect(cutEmbeddingText('short')).toBe('short');
  });

  it('does not split a surrogate pair at the cut', () => {
    const emoji = '\u{1F600}';
    const splitAtBoundary = `${'a'.repeat(1999)}${emoji}tail`;

    const cut = cutEmbeddingText(splitAtBoundary);
    expect(cut).toBe('a'.repeat(1999));
    expect(cut.length).toBe(1999);

    const completePair = `${'a'.repeat(1998)}${emoji}tail`;
    expect(cutEmbeddingText(completePair)).toBe(`${'a'.repeat(1998)}${emoji}`);
  });

  it('adds the query instruction to PREFERENCES only, after cutting the text', () => {
    const text = `${'x'.repeat(2005)}`;

    const job = prepareEmbeddingInput('JOB', text);
    const preferences = prepareEmbeddingInput('PREFERENCES', text);

    expect(job).toBe('x'.repeat(2000));
    expect(job.startsWith(EMBEDDING_QUERY_INSTRUCTION)).toBe(false);
    expect(preferences).toBe(`${EMBEDDING_QUERY_INSTRUCTION}${'x'.repeat(2000)}`);
  });
});
