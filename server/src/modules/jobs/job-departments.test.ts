import { describe, expect, it } from 'vitest';
import { DEPARTMENT_CODES, departmentFieldSchema, departmentSchema } from './job-departments.js';

describe('job departments', () => {
  it('lists every department code once', () => {
    expect(DEPARTMENT_CODES).toEqual([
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
    ]);
    expect(new Set(DEPARTMENT_CODES).size).toBe(19);
  });

  it('accepts every code and rejects anything else', () => {
    for (const code of DEPARTMENT_CODES) {
      expect(departmentSchema.parse(code)).toBe(code);
    }
    expect(departmentSchema.safeParse('ENGINEERING').success).toBe(false);
    expect(departmentSchema.safeParse('design').success).toBe(false);
    expect(departmentSchema.safeParse('').success).toBe(false);
  });

  it('handles a nullable department and empty string', () => {
    expect(departmentFieldSchema.parse(null)).toBeNull();
    expect(departmentFieldSchema.parse('')).toBeNull();
    expect(departmentFieldSchema.parse(' DESIGN ')).toBe('DESIGN');
    expect(departmentFieldSchema.safeParse('Nope').success).toBe(false);
  });
});
