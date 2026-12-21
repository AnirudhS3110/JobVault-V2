import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_MODEL_ID, EMBEDDING_MODEL_REVISION, EMBEDDING_QUERY_INSTRUCTION } from './embedding.config.js';

interface MockTensor {
  data: Float32Array;
  dims: number[];
}

type MockExtractor = (input: string, options: { pooling: string; normalize: boolean }) => Promise<MockTensor>;

interface MockEnv {
  allowRemoteModels: boolean;
  allowLocalModels: boolean;
  localModelPath: string;
  cacheDir: string | null;
  fetch: (input: string | URL, init?: RequestInit) => Promise<Response>;
  logLevel: number;
}

const mocks = vi.hoisted(() => {
  const pipeline = vi.fn<
    (task: string, model: string, options: Record<string, unknown>) => Promise<unknown>
  >();
  const env: MockEnv = {
    allowRemoteModels: true,
    allowLocalModels: true,
    localModelPath: '/default',
    cacheDir: null,
    fetch: vi.fn(() => Promise.reject(new Error('default fetch'))),
    logLevel: 0,
  };
  return { pipeline, env, LogLevel: { NONE: 50 } };
});

vi.mock('@huggingface/transformers', () => ({
  pipeline: mocks.pipeline,
  env: mocks.env,
  LogLevel: mocks.LogLevel,
}));

const { createEmbedder } = await import('./embedder.js');

function makeExtractor(vector = Float32Array.from({ length: 384 }, (_, index) => index / 384)) {
  return vi.fn<MockExtractor>(() => Promise.resolve({ data: vector, dims: [1, 384] }));
}

beforeEach(() => {
  mocks.pipeline.mockReset();
  mocks.env.allowRemoteModels = true;
  mocks.env.allowLocalModels = false;
  mocks.env.localModelPath = '/default';
  mocks.env.cacheDir = null;
  mocks.env.logLevel = 0;
});

describe('createEmbedder', () => {
  it('loads once on first use and shares the load between simultaneous calls', async () => {
    let resolvePipeline: ((extractor: MockExtractor) => void) | undefined;
    const pending = new Promise<MockExtractor>((resolve) => {
      resolvePipeline = resolve;
    });
    mocks.pipeline.mockReturnValue(pending);
    const extractor = makeExtractor();
    const embedder = createEmbedder({ modelDir: '/models', allowDownload: false });

    expect(mocks.pipeline).not.toHaveBeenCalled();
    const first = embedder.embed('JOB', 'First text');
    const second = embedder.embed('JOB', 'Second text');
    await vi.waitFor(() => expect(mocks.pipeline).toHaveBeenCalledTimes(1));

    resolvePipeline?.(extractor);
    await Promise.all([first, second]);
    await embedder.embed('JOB', 'Third text');

    expect(mocks.pipeline).toHaveBeenCalledTimes(1);
    expect(extractor).toHaveBeenCalledTimes(3);
  });

  it('does not remember a failed load', async () => {
    const extractor = makeExtractor();
    mocks.pipeline.mockRejectedValueOnce(new Error('model load failed')).mockResolvedValueOnce(extractor);
    const embedder = createEmbedder({ modelDir: '/models', allowDownload: false });

    await expect(embedder.embed('JOB', 'First try')).rejects.toThrow('model load failed');
    const vector = await embedder.embed('JOB', 'Second try');

    expect(vector).toHaveLength(384);
    expect(mocks.pipeline).toHaveBeenCalledTimes(2);
  });

  it('uses one ONNX thread, the pinned revision, the dtype and cls pooling', async () => {
    const extractor = makeExtractor();
    mocks.pipeline.mockResolvedValue(extractor);
    const embedder = createEmbedder({ modelDir: '/models', allowDownload: false });

    await embedder.embed('JOB', 'Backend developer');

    expect(mocks.pipeline).toHaveBeenCalledWith('feature-extraction', EMBEDDING_MODEL_ID, expect.any(Object));
    const pipelineOptions = mocks.pipeline.mock.calls[0]?.[2];
    expect(pipelineOptions).toMatchObject({
      revision: EMBEDDING_MODEL_REVISION,
      dtype: 'q8',
      device: 'cpu',
      session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
    });
    expect(extractor).toHaveBeenCalledWith('Backend developer', { pooling: 'cls', normalize: true });
  });

  it('never allows remote access or network calls when allowDownload is false', async () => {
    mocks.pipeline.mockResolvedValue(makeExtractor());
    const embedder = createEmbedder({ modelDir: '/models', allowDownload: false });

    await embedder.embed('JOB', 'Backend developer');

    expect(mocks.env.allowRemoteModels).toBe(false);
    expect(mocks.env.allowLocalModels).toBe(true);
    expect(mocks.env.localModelPath).toBe(path.resolve('/models'));
    expect(mocks.env.logLevel).toBe(50);
    expect(mocks.pipeline.mock.calls[0]?.[2]).toMatchObject({ local_files_only: true });
    await expect(mocks.env.fetch('https://huggingface.co/model')).rejects.toThrow();
    expect(process.env.ORT_DISABLE_TELEMETRY).toBe('1');
    expect(process.env.HF_HUB_DISABLE_TELEMETRY).toBe('1');
  });

  it('allows remote model loading only when requested', async () => {
    mocks.pipeline.mockResolvedValue(makeExtractor());
    const embedder = createEmbedder({ modelDir: '/models', allowDownload: true });

    await embedder.embed('JOB', 'Backend developer');

    expect(mocks.env.allowRemoteModels).toBe(true);
    expect(mocks.pipeline.mock.calls[0]?.[2]).toMatchObject({ local_files_only: false });
  });

  it('adds the query instruction to PREFERENCES only and cuts the text first', async () => {
    const extractor = makeExtractor();
    mocks.pipeline.mockResolvedValue(extractor);
    const embedder = createEmbedder({ modelDir: '/models', allowDownload: false });
    const long = `${'x'.repeat(2005)}`;

    await embedder.embed('JOB', long);
    await embedder.embed('PREFERENCES', long);

    const calls = extractor.mock.calls;
    expect(calls[0]?.[0]).toBe('x'.repeat(2000));
    expect(calls[1]?.[0]).toBe(`${EMBEDDING_QUERY_INSTRUCTION}${'x'.repeat(2000)}`);
  });
});
