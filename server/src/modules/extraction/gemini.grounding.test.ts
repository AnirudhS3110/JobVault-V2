import { describe, expect, it } from 'vitest';
import { isDateStated, isPhoneStated, isStated, wholeEmailsIn } from './gemini.grounding.js';

describe('isStated', () => {
  it.each([
    ['BACKEND   engineer', 'Backend Engineer at Acme'],
    ['Freshers', '🚨 𝐅𝐑𝐄𝐒𝐇𝐄𝐑𝐒 & 𝐄𝐗𝐏𝐄𝐑𝐈𝐄𝐍𝐂𝐄𝐃'],
    ['3+ years', 'You bring 𝟯+ 𝘆𝗲𝗮𝗿𝘀 of Python'],
    ['Acme', 'Ａｃｍｅ is hiring'],
    ['C++', 'Skills: C++, Rust'],
    ['Node.js', 'Node.js.'],
    ['.NET', 'C# and .NET developers'],
    ['₹5,00,000 - ₹8,00,000', 'CTC ₹5,00,000 - ₹8,00,000 per year'],
    ['3 years', '13 years ago we began. Needs 3 years.'], // a later whole match counts
    ['東京', '勤務地は東京都です'],
  ])('finds %j in %j', (value, text) => {
    expect(isStated(value, text)).toBe(true);
  });

  it.each([
    ['Java', 'JavaScript and TypeScript'],
    ['Script', 'TypeScript'],
    ['C', 'C++ and C#'],
    ['Node', 'Node.js'],
    ['Intern', 'an international team'],
    ['Acme Corporation', 'Acme Corp'],
    ['Freshers', '𝐅𝐑𝐄𝐒𝐇 ideas'],
    ['3 years', '13 years'],
    ['3 years', '2.3 years'],
    ['3 years', '2-3 years'],
    ['3 years', '2 to 3 years'],
    ['3 years', 'three years'],
    ['5', '5+ years'],
    ['₹10', '₹10,000'],
    ['₹5', '₹5 to ₹8 lakh'],
    ['₹501', 'Fee ₹50¹'], // a footnote mark is not a digit
    ['102', '10² m'],
    ['', 'anything'],
    ['-', 'full-time'],
  ])('does not find %j in %j', (value, text) => {
    expect(isStated(value, text)).toBe(false);
  });
});

describe('isDateStated', () => {
  it.each([
    'Apply by 2027-01-15.',
    'Deadline 15/01/2027',
    'Deadline 01/15/2027',
    'Closes 15 January 2027',
    'Closes 15th of Jan, 2027',
    'Closes January 15th, 2027',
    'Closes 𝟭𝟱 𝗝𝗮𝗻 𝟮𝟬𝟮𝟳',
  ])('finds 2027-01-15 in %j', (text) => {
    expect(isDateStated('2027-01-15', text)).toBe(true);
  });

  it.each(['Founded in 2027', 'Closes 15 January', 'January 2027', '15 February 2027', '115/01/2027', '15 January 20271'])(
    'does not find 2027-01-15 in %j',
    (text) => {
      expect(isDateStated('2027-01-15', text)).toBe(false);
    },
  );

  it('does not choose a reading for a date that could mean two days', () => {
    expect(isDateStated('2027-01-05', '05/01/2027')).toBe(false);
    expect(isDateStated('2027-05-01', '05/01/2027')).toBe(false);
    expect(isDateStated('2027-05-05', '05/05/2027')).toBe(true);
  });

  it.each([
    "Apply By 20 Jan' 27",
    "Apply By 20 Jan '27",
    "Apply By Jan 20, '27",
    'Apply By 20 Jan’ 27',
  ])('finds 2027-01-20 in %j with an apostrophe before a two-digit year', (text) => {
    expect(isDateStated('2027-01-20', text)).toBe(true);
  });

  it.each(["Apply By 20 Jan 27", "Apply By 20 Jan' 26", "Apply By Jan 20, '26"])(
    'does not find 2027-01-20 in %j without the apostrophe or with another year',
    (text) => {
      expect(isDateStated('2027-01-20', text)).toBe(false);
    },
  );
});

describe('contacts on a page', () => {
  it('finds a phone number written with styled digits, as LinkedIn posts do', () => {
    expect(isPhoneStated('+91 98765 43210', 'Call\nWhatsApp: +𝟗𝟏 𝟗𝟖𝟕𝟔𝟓 𝟒𝟑𝟐𝟏𝟎')).toBe(true);
    expect(isPhoneStated('98765 43210', 'Ref 198765 43210')).toBe(false);
    expect(isPhoneStated('9876543210', '98765\n43210')).toBe(false);
  });

  it('finds an email next to dashes, quotes and markdown', () => {
    expect([...wholeEmailsIn("-hr@acme.example- 'jobs@acme.example' _cv@acme.example_")]).toEqual([
      'hr@acme.example',
      'jobs@acme.example',
      '_cv@acme.example',
    ]);
  });
});
