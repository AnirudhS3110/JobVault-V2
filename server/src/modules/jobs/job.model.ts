import { model, Schema, type HydratedDocument, type Types } from 'mongoose';
import { DEPARTMENT_CODES, type DepartmentCode } from './job-departments.js';
import type { JobFacets } from './job-facets.js';

export const JOB_VISIBILITIES = ['PUBLIC', 'PRIVATE', 'COMMUNITY'] as const;
export type JobVisibility = (typeof JOB_VISIBILITIES)[number];

/** Why a creator deleted a job. Set together with `deletedAt` and never changed afterwards. */
export const JOB_DELETION_REASONS = ['FAKE_OR_MISLEADING', 'REMOVED_BY_CREATOR'] as const;
export type JobDeletionReason = (typeof JOB_DELETION_REASONS)[number];

const jobFacetsSchema = new Schema<JobFacets>(
  {
    workModes: { type: [String], default: [] },
    cities: { type: [String], default: [] },
    experienceMin: { type: Number, default: null },
    experienceMax: { type: Number, default: null },
    jobTypes: { type: [String], default: [] },
    salaryMin: { type: Number, default: null },
    salaryMax: { type: Number, default: null },
    stipendMin: { type: Number, default: null },
    stipendMax: { type: Number, default: null },
    durationMin: { type: Number, default: null },
    durationMax: { type: Number, default: null },
    skillKeys: { type: [String], default: [] },
  },
  { _id: false },
);

export interface IJobCommunityShare {
  communityId: Types.ObjectId;
  sharedAt: Date;
}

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
  contactEmails: string[];
  contactPhones: string[];
  closingDate: Date | null;
  department: DepartmentCode | null;
  /** Derived from the free-text facts above; internal, never returned by the API. */
  facets?: JobFacets;
  visibility: JobVisibility;
  /** Where a COMMUNITY job is shared. Not empty exactly when `visibility` is COMMUNITY. */
  communityIds: Types.ObjectId[];
  /** When the job was shared in each community; internal, never returned by the API. */
  communityShares: IJobCommunityShare[];
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
  deletionReason: JobDeletionReason | null;
  createdAt: Date;
  updatedAt: Date;
}

export type JobDocument = HydratedDocument<IJob>;

const communityShareSchema = new Schema<IJobCommunityShare>(
  {
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    sharedAt: { type: Date, required: true },
  },
  { _id: false },
);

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
    contactEmails: { type: [String], default: [] },
    contactPhones: { type: [String], default: [] },
    closingDate: { type: Date, default: null },
    department: { type: String, enum: DEPARTMENT_CODES, default: null },
    facets: { type: jobFacetsSchema },
    visibility: { type: String, enum: JOB_VISIBILITIES, required: true },
    communityIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Community' }], default: [] },
    communityShares: { type: [communityShareSchema], default: [] },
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
// New jobs and the latest job per community, by when each was shared.
jobSchema.index({ 'communityShares.communityId': 1, 'communityShares.sharedAt': -1 });

export const Job = model<IJob>('Job', jobSchema);
