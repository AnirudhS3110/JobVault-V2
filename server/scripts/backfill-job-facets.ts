import { pathToFileURL } from 'node:url';
import mongoose, { type Types } from 'mongoose';
import { deriveJobFacets } from '../src/modules/jobs/job-facets.js';
import { Job } from '../src/modules/jobs/job.model.js';

export interface BackfillJobFacetsResult {
  scanned: number;
  updated: number;
}

interface BackfillJobSource {
  _id: Types.ObjectId;
  title?: string | null;
  location?: string | null;
  employmentType?: string | null;
  experience?: string | null;
  salary?: string | null;
  internshipDuration?: string | null;
  skills?: string[] | null;
}

/** Derives and stores `facets` for every job, touching no other field (including `updatedAt`). */
export async function backfillJobFacets(): Promise<BackfillJobFacetsResult> {
  let scanned = 0;
  let updated = 0;
  const cursor = Job.find(
    {},
    '_id title location employmentType experience salary internshipDuration skills',
  )
    .lean<BackfillJobSource[]>()
    .cursor();

  for await (const job of cursor) {
    scanned += 1;
    const facets = deriveJobFacets(job);
    // Raw collection update so Mongoose timestamps do not move `updatedAt`.
    const result = await Job.collection.updateOne({ _id: job._id }, { $set: { facets } });
    if (result.modifiedCount > 0) {
      updated += 1;
    }
  }
  return { scanned, updated };
}

async function main(): Promise<void> {
  // Loaded here, not at the top, so importing the function above (tests) never reads `.env`.
  await import('dotenv/config');
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not set');
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  try {
    const result = await backfillJobFacets();
    console.log(`Scanned ${result.scanned} jobs; updated ${result.updated} jobs`);
  } finally {
    await mongoose.disconnect();
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    console.error('Backfill failed:', error instanceof Error ? error.message : 'unknown error');
    process.exitCode = 1;
  });
}
