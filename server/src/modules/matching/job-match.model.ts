import { model, Schema, type Types } from 'mongoose';

export const REQUIREMENT_IMPORTANCES = ['MUST', 'NICE'] as const;
export type RequirementImportance = (typeof REQUIREMENT_IMPORTANCES)[number];

export const REQUIREMENT_RESULTS = ['MET', 'PARTLY', 'MISSING'] as const;
export type RequirementResult = (typeof REQUIREMENT_RESULTS)[number];

/** Kept 90 days after scoring. */
export const JOB_MATCH_TTL_SECONDS = 90 * 24 * 60 * 60;

/** The three fields stored and returned per requirement. */
export interface JobRequirement {
  text: string;
  importance: RequirementImportance;
  result: RequirementResult;
}

/** How well one user's preferences meet one job. Private to that user; never makes a job visible. */
export interface IJobMatch {
  userId: Types.ObjectId;
  jobId: Types.ObjectId;
  preferencesHash: string;
  contentHash: string;
  score: number | null;
  requirements: JobRequirement[];
  limitedByExperience: boolean;
  /** The quick read rated the job 0: no score, never returned by the API, only remembered. */
  notSuitable: boolean;
  scoredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type JobMatchDocument = IJobMatch & { _id: Types.ObjectId };

const requirementSchema = new Schema<JobRequirement>(
  {
    text: { type: String, required: true },
    importance: { type: String, enum: REQUIREMENT_IMPORTANCES, required: true },
    result: { type: String, enum: REQUIREMENT_RESULTS, required: true },
  },
  { _id: false },
);

const jobMatchSchema = new Schema<IJobMatch>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    jobId: { type: Schema.Types.ObjectId, ref: 'Job', required: true },
    preferencesHash: { type: String, required: true },
    contentHash: { type: String, required: true },
    score: { type: Number, default: null },
    requirements: { type: [requirementSchema], default: [] },
    limitedByExperience: { type: Boolean, default: false },
    notSuitable: { type: Boolean, default: false },
    scoredAt: { type: Date, required: true },
  },
  { timestamps: true },
);

// One match per user and job; also serves the user's match list and older-preference deletion.
jobMatchSchema.index({ userId: 1, jobId: 1 }, { unique: true });
// Matches are removed 90 days after they were scored.
jobMatchSchema.index({ scoredAt: 1 }, { expireAfterSeconds: JOB_MATCH_TTL_SECONDS });

export const JobMatch = model<IJobMatch>('JobMatch', jobMatchSchema);
