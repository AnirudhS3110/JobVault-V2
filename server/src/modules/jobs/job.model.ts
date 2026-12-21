import { model, Schema, type HydratedDocument, type Types } from 'mongoose';

export const JOB_VISIBILITIES = ['PUBLIC', 'PRIVATE', 'COMMUNITY'] as const;
export type JobVisibility = (typeof JOB_VISIBILITIES)[number];

/** Why a creator deleted a job. Set together with `deletedAt` and never changed afterwards. */
export const JOB_DELETION_REASONS = ['FAKE_OR_MISLEADING', 'REMOVED_BY_CREATOR'] as const;
export type JobDeletionReason = (typeof JOB_DELETION_REASONS)[number];

export interface IJob {
  title: string;
  company: string;
  description: string | null;
  sourceUrl: string;
  applicationUrl: string | null;
  location: string | null;
  employmentType: string | null;
  experience: string | null;
  salary: string | null;
  internshipDuration: string | null;
  skills: string[];
  closingDate: Date | null;
  visibility: JobVisibility;
  /** Where a COMMUNITY job is shared. Not empty exactly when `visibility` is COMMUNITY. */
  communityIds: Types.ObjectId[];
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
  deletionReason: JobDeletionReason | null;
  createdAt: Date;
  updatedAt: Date;
}

export type JobDocument = HydratedDocument<IJob>;

const jobSchema = new Schema<IJob>(
  {
    title: { type: String, required: true, trim: true },
    company: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    sourceUrl: { type: String, required: true, trim: true },
    applicationUrl: { type: String, default: null },
    location: { type: String, default: null },
    employmentType: { type: String, default: null },
    experience: { type: String, default: null },
    salary: { type: String, default: null },
    internshipDuration: { type: String, default: null },
    skills: { type: [String], default: [] },
    closingDate: { type: Date, default: null },
    visibility: { type: String, enum: JOB_VISIBILITIES, required: true },
    communityIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Community' }], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deletedAt: { type: Date, default: null },
    deletionReason: { type: String, enum: JOB_DELETION_REASONS, default: null },
  },
  { timestamps: true },
);

// Explore: PUBLIC, not deleted, newest first (`_id` is the stable tie-breaker).
jobSchema.index({ visibility: 1, deletedAt: 1, createdAt: -1, _id: -1 });
// My Contributions: one creator's jobs, newest first.
jobSchema.index({ createdBy: 1, deletedAt: 1, createdAt: -1, _id: -1 });
// The jobs of one community, newest first.
jobSchema.index({ communityIds: 1, deletedAt: 1, createdAt: -1, _id: -1 });

export const Job = model<IJob>('Job', jobSchema);
