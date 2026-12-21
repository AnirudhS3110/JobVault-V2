/** Constants shared by the API and the worker for the embedding model. No model library import. */
export const EMBEDDING_MODEL_ID = 'Snowflake/snowflake-arctic-embed-s';
export const EMBEDDING_MODEL_REVISION = 'e596f507467533e48a2e17c007f0e1dacc837b33';
export const EMBEDDING_DTYPE = 'q8';
export const EMBEDDING_DIMENSIONS = 384;
export const EMBEDDING_POOLING = 'cls';
export const EMBEDDING_NORMALIZE = true;
export const EMBEDDING_MAX_CHARS = 2000;
/** Prepended to PREFERENCES texts when they are embedded, never stored. */
export const EMBEDDING_QUERY_INSTRUCTION = 'Represent this sentence for searching relevant passages: ';
export const DEFAULT_EMBEDDING_MODEL_DIR = './.models';

export const EMBEDDING_KINDS = ['JOB', 'PREFERENCES'] as const;
export type EmbeddingKind = (typeof EMBEDDING_KINDS)[number];

/** Files `npm run model:download` fetches into `<modelDir>/<model id>/`, and the worker reads. */
export const EMBEDDING_MODEL_FILES = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/model_quantized.onnx',
] as const;
