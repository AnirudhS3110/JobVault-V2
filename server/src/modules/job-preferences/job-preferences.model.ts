import { model, Schema, type Types } from 'mongoose';

export const JOB_TYPES = ['FULL_TIME', 'PART_TIME', 'INTERNSHIP', 'CONTRACT'] as const;
export type JobType = (typeof JOB_TYPES)[number];

/** What work a user is looking for. One record per user, private to its owner. */
export interface IJobPreferences {
  userId: Types.ObjectId;
  roles: string[];
  skills: string[];
  experienceYears: number | null;
  summary: string | null;
  locations: string[];
  jobTypes: JobType[];
  createdAt: Date;
  updatedAt: Date;
}

const jobPreferencesSchema = new Schema<IJobPreferences>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    roles: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    experienceYears: { type: Number, default: null },
    summary: { type: String, default: null },
    locations: { type: [String], default: [] },
    jobTypes: { type: [String], enum: JOB_TYPES, default: [] },
  },
  { timestamps: true },
);

export const JobPreferences = model<IJobPreferences>('JobPreferences', jobPreferencesSchema);
