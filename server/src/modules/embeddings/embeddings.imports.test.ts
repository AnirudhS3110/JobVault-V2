import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('API-side embedding files', () => {
  it('do not import the model library, and the config has no imports at all', () => {
    const files = [
      'embedding.config.ts',
      'embedding.text.ts',
      'search-vector.model.ts',
      'embeddings.service.ts',
      'embedding.queue.ts',
    ];

    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/@huggingface\/transformers/);
      expect(source, file).not.toMatch(/from\s+['"]@huggingface\/transformers['"]/);
    }

    const configSource = readFileSync(new URL('embedding.config.ts', import.meta.url), 'utf8');
    expect(configSource).not.toMatch(/^\s*(import|export)\b.*\bfrom\s/m);
  });

  it('keep the worker-side embedder free of Jobs and Applications imports', () => {
    const files = [
      'embedding.processor.ts',
      'embedder.ts',
      'search-vector.model.ts',
      'embedding.config.ts',
    ];

    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const imports = source.split('\n').filter((line) => /^\s*(import|export)\b.*from\s/.test(line));
      expect(
        imports.filter((line) => /modules\/(jobs|applications)|\.\.\/(jobs|applications)\//.test(line)),
        file,
      ).toEqual([]);
    }
  });
});
