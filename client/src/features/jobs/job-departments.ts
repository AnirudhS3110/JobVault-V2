/** The fixed list of departments the server accepts (docs/superpowers/plans/2026-12-22-explore-filters.md). */
export const JOB_DEPARTMENT_CODES = [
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
] as const

export type Department = (typeof JOB_DEPARTMENT_CODES)[number]

export function isDepartment(value: unknown): value is Department {
  return typeof value === 'string' && (JOB_DEPARTMENT_CODES as readonly string[]).includes(value)
}
