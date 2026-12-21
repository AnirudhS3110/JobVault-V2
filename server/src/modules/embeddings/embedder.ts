import path from 'node:path';
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_DTYPE,
  EMBEDDING_MODEL_ID,
  EMBEDDING_MODEL_REVISION,
  EMBEDDING_NORMALIZE,
  EMBEDDING_POOLING,
  type EmbeddingKind,
} from './embedding.config.js';
import { prepareEmbeddingInput } from './embedding.text.js';

export interface Embedder {
  embed(kind: EmbeddingKind, text: string): Promise<Float32Array>;
}

export interface EmbedderOptions {
  /** Directory holding `<model id>/...` files. */
  modelDir: string;
  /** When false, the model library can never contact the network. */
  allowDownload: boolean;
}

type Extractor = (
  input: string,
  options: { pooling: typeof EMBEDDING_POOLING; normalize: typeof EMBEDDING_NORMALIZE },
) => Promise<{ data: unknown }>;

interface TransformersModule {
  pipeline: (
    task: 'feature-extraction',
    model: string,
    options: {
      revision: string;
      dtype: string;
      local_files_only: boolean;
      device: 'cpu';
      cache_dir: string;
      session_options: { intraOpNumThreads: number; interOpNumThreads: number };
    },
  ) => Promise<Extractor>;
  env: {
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    localModelPath: string;
    cacheDir: string | null;
    fetch: (input: string | URL, init?: RequestInit) => Promise<Response>;
    logLevel: number;
  };
  LogLevel: { NONE: number };
}

async function loadModel(modelDir: string, allowDownload: boolean): Promise<Extractor> {
  // Telemetry is off before the native ONNX binding and the model library are loaded.
  process.env.ORT_DISABLE_TELEMETRY = '1';
  process.env.HF_HUB_DISABLE_TELEMETRY = '1';
  const transformers = (await import('@huggingface/transformers')) as unknown as TransformersModule;
  const { env } = transformers;
  env.logLevel = transformers.LogLevel.NONE;
  env.allowLocalModels = true;
  env.localModelPath = modelDir;
  env.cacheDir = modelDir;
  env.allowRemoteModels = allowDownload;
  if (allowDownload) {
    env.fetch = globalThis.fetch.bind(globalThis);
  } else {
    env.fetch = () => Promise.reject(new Error('Remote model downloads are disabled'));
  }

  const extractor = await transformers.pipeline('feature-extraction', EMBEDDING_MODEL_ID, {
    revision: EMBEDDING_MODEL_REVISION,
    dtype: EMBEDDING_DTYPE,
    local_files_only: !allowDownload,
    device: 'cpu',
    cache_dir: modelDir,
    session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
  });
  return extractor;
}

export function createEmbedder(options: EmbedderOptions): Embedder {
  const modelDir = path.resolve(options.modelDir);
  let modelPromise: Promise<Extractor> | null = null;

  function getModel(): Promise<Extractor> {
    if (!modelPromise) {
      modelPromise = loadModel(modelDir, options.allowDownload).catch((error: unknown) => {
        // A failed load is attempted again on the next call.
        modelPromise = null;
        throw error;
      });
    }
    return modelPromise;
  }

  return {
    async embed(kind: EmbeddingKind, text: string): Promise<Float32Array> {
      const extractor = await getModel();
      const result = await extractor(prepareEmbeddingInput(kind, text), {
        pooling: EMBEDDING_POOLING,
        normalize: EMBEDDING_NORMALIZE,
      });
      if (!(result.data instanceof Float32Array) || result.data.length !== EMBEDDING_DIMENSIONS) {
        throw new Error('Embedding model returned an unexpected vector');
      }
      return new Float32Array(result.data);
    },
  };
}
