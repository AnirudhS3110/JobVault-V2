/**
 * Job departments live in a neutral module so extraction files can use the shared list without
 * importing the Jobs module (docs/DECISIONS.md J3). This file keeps the Jobs module's import path.
 */
export {
  DEPARTMENT_CODES,
  DEPARTMENT_LABELS,
  departmentFieldSchema,
  departmentSchema,
} from '../departments.js';
export type { DepartmentCode } from '../departments.js';
