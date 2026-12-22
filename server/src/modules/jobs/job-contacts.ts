import { z } from 'zod';

/** Limits for contact emails and phone numbers, shared by Jobs and extraction. */
export const MAX_CONTACT_EMAILS = 5;
export const MAX_CONTACT_PHONES = 5;
export const MAX_CONTACT_EMAIL_LENGTH = 254;
export const MAX_CONTACT_PHONE_LENGTH = 30;
export const MIN_CONTACT_PHONE_DIGITS = 7;
export const MAX_CONTACT_PHONE_DIGITS = 15;

export function phoneDigits(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

function collapsePhoneSpace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function phoneProblem(value: string): string | null {
  if (value.length > MAX_CONTACT_PHONE_LENGTH) {
    return `Phone must be at most ${MAX_CONTACT_PHONE_LENGTH} characters`;
  }
  if (!/^\+?[0-9 ().-]+$/.test(value)) {
    return 'Phone may contain only digits, spaces and + ( ) - . with + only first';
  }
  const digits = phoneDigits(value);
  if (digits.length < MIN_CONTACT_PHONE_DIGITS || digits.length > MAX_CONTACT_PHONE_DIGITS) {
    return `Phone must have ${MIN_CONTACT_PHONE_DIGITS} to ${MAX_CONTACT_PHONE_DIGITS} digits`;
  }
  return null;
}

export const contactEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(MAX_CONTACT_EMAIL_LENGTH, `Email must be at most ${MAX_CONTACT_EMAIL_LENGTH} characters`)
  .pipe(z.email('Must be a valid email address'));

export const contactPhoneSchema = z
  .string()
  .transform(collapsePhoneSpace)
  .superRefine((value, ctx) => {
    const problem = phoneProblem(value);
    if (problem !== null) {
      ctx.addIssue({ code: 'custom', message: problem });
    }
  });

function uniqueEmails(emails: string[]): string[] {
  const seen = new Set<string>();
  return emails.filter((email) => {
    const key = email.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function uniquePhones(phones: string[]): string[] {
  const seen = new Set<string>();
  return phones.filter((phone) => {
    const key = phoneDigits(phone);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export const contactEmailsField = z
  .array(contactEmailSchema)
  .max(MAX_CONTACT_EMAILS, `At most ${MAX_CONTACT_EMAILS} emails are allowed`)
  .transform(uniqueEmails);

export const contactPhonesField = z
  .array(contactPhoneSchema)
  .max(MAX_CONTACT_PHONES, `At most ${MAX_CONTACT_PHONES} phone numbers are allowed`)
  .transform(uniquePhones);
