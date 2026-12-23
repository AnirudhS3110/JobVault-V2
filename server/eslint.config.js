import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['dist', 'coverage']),
  {
    files: ['src/**/*.ts', 'scripts/**/*.ts'],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      globals: globals.node,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // docs/DECISIONS.md J3: the extraction worker never creates, reads or changes Jobs or
    // Applications. Only the Jobs service creates a Job, when the user confirms a draft.
    files: [
      'src/workers/**/*.ts',
      'src/modules/extraction/extraction.processor.ts',
      'src/modules/extraction/extractors.ts',
      'src/modules/extraction/job-data.ts',
      'src/modules/extraction/page-text.ts',
      'src/modules/extraction/read-job-page.ts',
      'src/modules/extraction/captured-page.ts',
      'src/modules/extraction/extraction.data.ts',
      'src/modules/extraction/gemini.*.ts',
      'src/modules/ai/**/*.ts',
      'src/modules/ai-keys/ai-key.resolver.ts',
      'src/modules/ai-keys/user-key.reader.ts',
      'src/modules/extraction/page-fetcher*.ts',
      'src/modules/extraction/browser-host.ts',
      'src/modules/extraction/chrome-reader.ts',
      'src/modules/extraction/linkedin-extractor.ts',
      'src/modules/extraction/linkedin-short-link.ts',
      'src/modules/resume/resume.processor.ts',
      'src/modules/resume/resume.draft.ts',
      'src/modules/resume/resume.model.ts',
      'src/modules/matching/matching.processor.ts',
      'src/modules/matching/matching.prompt.ts',
      'src/modules/matching/matching.quick-read.ts',
      'src/modules/matching/matching.score.ts',
      'src/modules/matching/matching.ranking.ts',
      'src/modules/matching/matching.content.ts',
      'src/modules/matching/match-run.model.ts',
      'src/modules/matching/job-match.model.ts',
      'src/modules/embeddings/embedding.processor.ts',
      'src/modules/embeddings/embedder.ts',
      'src/modules/embeddings/embedding.text.ts',
      'src/modules/embeddings/search-vector.model.ts',
      'src/modules/embeddings/embedding.config.ts',
    ],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/modules/jobs/**',
                '**/modules/applications/**',
                '**/jobs/**',
                '**/applications/**',
                // Pure schemas and normalising helpers only: no Job model or service.
                '!**/jobs/job-contacts.js',
                '!**/modules/jobs/job-contacts.js',
              ],
              message: 'The extraction worker must not use Jobs or Applications (docs/DECISIONS.md J3).',
            },
          ],
        },
      ],
    },
  },
]);
