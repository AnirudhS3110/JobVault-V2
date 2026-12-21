import 'dotenv/config';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_EMBEDDING_MODEL_DIR,
  EMBEDDING_MODEL_FILES,
  EMBEDDING_MODEL_ID,
  EMBEDDING_MODEL_REVISION,
} from '../src/modules/embeddings/embedding.config.js';
import { createEmbedder } from '../src/modules/embeddings/embedder.js';

const REMOTE_HOST = 'https://huggingface.co';

async function downloadFile(url: string, target: string): Promise<number> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.download-${process.pid}`;
  try {
    await writeFile(temporary, buffer);
    await rename(temporary, target);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  return buffer.byteLength;
}

async function main(): Promise<void> {
  const modelDir = path.resolve(process.env.EMBEDDING_MODEL_DIR || DEFAULT_EMBEDDING_MODEL_DIR);
  const modelRoot = path.join(modelDir, EMBEDDING_MODEL_ID);
  let totalBytes = 0;

  console.log(`Downloading ${EMBEDDING_MODEL_ID}@${EMBEDDING_MODEL_REVISION} into ${modelDir}`);
  for (const file of EMBEDDING_MODEL_FILES) {
    const url = `${REMOTE_HOST}/${EMBEDDING_MODEL_ID}/resolve/${EMBEDDING_MODEL_REVISION}/${file}`;
    const target = path.join(modelRoot, file);
    const bytes = await downloadFile(url, target);
    totalBytes += bytes;
    console.log(`  ${file}: ${(bytes / (1024 * 1024)).toFixed(2)} MB`);
  }

  const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
  console.log(`Model size: ${totalMb} MB (${totalBytes} bytes)`);

  const embedder = createEmbedder({ modelDir, allowDownload: false });
  const started = Date.now();
  const vector = await embedder.embed('JOB', 'Backend developer. Skills: Node.js, MongoDB');
  console.log(
    `Loaded with downloads off and embedded one sentence in ${Date.now() - started} ms: ${vector.length} dimensions`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error(`Model download failed: ${message}`);
  process.exitCode = 1;
});
