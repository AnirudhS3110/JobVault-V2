import { z } from 'zod';

/** The fixed list of job departments. The server sends these codes; the client owns the labels. */
export const DEPARTMENT_CODES = [
  'SOFTWARE_ENGINEERING',
  'DATA_AI',
  'IT_INFRASTRUCTURE',
  'CYBER_SECURITY',
  'QUALITY_ASSURANCE',
  'HARDWARE_CORE_ENGINEERING',
  'PRODUCT_MANAGEMENT',
  'DESIGN',
  'MARKETING',
  'SALES',
  'CUSTOMER_SUPPORT',
  'FINANCE',
  'HUMAN_RESOURCES',
  'OPERATIONS',
  'CONSULTING',
  'LEGAL',
  'HEALTHCARE',
  'EDUCATION',
  'OTHER',
] as const;

export type DepartmentCode = (typeof DEPARTMENT_CODES)[number];

/** Short labels used only to describe the list to Gemini in the extraction prompt. */
export const DEPARTMENT_LABELS: Record<DepartmentCode, string> = {
  SOFTWARE_ENGINEERING: 'Software Engineering',
  DATA_AI: 'Data & AI',
  IT_INFRASTRUCTURE: 'IT & Infrastructure',
  CYBER_SECURITY: 'Cyber Security',
  QUALITY_ASSURANCE: 'Quality Assurance & Testing',
  HARDWARE_CORE_ENGINEERING: 'Hardware & Core Engineering',
  PRODUCT_MANAGEMENT: 'Product Management',
  DESIGN: 'Design & Creative',
  MARKETING: 'Marketing & Communications',
  SALES: 'Sales & Business Development',
  CUSTOMER_SUPPORT: 'Customer Support',
  FINANCE: 'Finance & Accounting',
  HUMAN_RESOURCES: 'Human Resources',
  OPERATIONS: 'Operations & Supply Chain',
  CONSULTING: 'Consulting',
  LEGAL: 'Legal & Compliance',
  HEALTHCARE: 'Healthcare & Life Sciences',
  EDUCATION: 'Teaching & Training',
  OTHER: 'Other',
};

export const departmentSchema = z.enum(DEPARTMENT_CODES);

/** Optional department field: a code or null. Blank strings are stored as null. */
export const departmentFieldSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() : value),
  z.preprocess((value) => (value === '' ? null : value), departmentSchema.nullable()),
);
