import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Embedder } from '../src/modules/embeddings/embedder.js';
import { evaluateMatching, parseCliArgs } from './evaluate-matching.js';

function fakeEmbedder(): Embedder {
  return {
    embed(_kind, text): Promise<Float32Array> {
      const vector = new Float32Array(384);
      vector[0] = text.toLowerCase().includes('chef') ? 0.7 : 1;
      return Promise.resolve(vector);
    },
  };
}

async function writeTinySet(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  const preferences = {
    roles: ['Backend developer'],
    skills: ['Node.js'],
    experienceYears: 1,
    summary: 'Build APIs.',
    locations: ['Remote'],
    jobTypes: ['FULL_TIME'],
  };
  const jobs = [
    {
      id: 'JOB1',
      title: 'Backend Engineer',
      company: 'Acme',
      description: 'Build APIs with Node.js.',
      location: 'Remote',
      employmentType: 'FULL_TIME',
      experience: '1-3 years',
      salary: null,
      internshipDuration: null,
      skills: ['Node.js'],
    },
    {
      id: 'JOB2',
      title: 'Chef',
      company: 'Kitchen',
      description: 'Cook meals.',
      location: 'Remote',
      employmentType: 'FULL_TIME',
      experience: null,
      salary: null,
      internshipDuration: null,
      skills: [],
    },
  ];
  await writeFile(
    path.join(folder, 'profiles.json'),
    JSON.stringify([{ id: 'P01', description: 'Backend fresher', preferences }]),
    'utf8',
  );
  await writeFile(path.join(folder, 'jobs.json'), JSON.stringify(jobs), 'utf8');
  await writeFile(
    path.join(folder, 'relevance.json'),
    JSON.stringify({ P01: { JOB1: 3 } }),
    'utf8',
  );
}

describe('evaluate-matching script', () => {
  it('parses the set folder and quick-read options', () => {
    expect(
      parseCliArgs(
        ['tiny-set', '--export-quick-read', 'prompts', '--import-quick-read', 'answers'],
        'default-set',
      ),
    ).toEqual({
      setDir: 'tiny-set',
      exportQuickReadDir: 'prompts',
      importQuickReadDir: 'answers',
      help: false,
    });
    expect(parseCliArgs([], 'default-set')).toEqual({
      setDir: 'default-set',
      help: false,
    });
    expect(() => parseCliArgs(['--export-quick-read'], 'default')).toThrow(/needs a folder/);
    expect(() => parseCliArgs(['--unknown'], 'default')).toThrow(/Unknown option/);
  });

  it('runs the quick read against an injected Gemini transport, waits between requests and hides the key', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'jobvault-eval-gemini-'));
    try {
      const setDir = path.join(root, 'set');
      await mkdir(path.join(setDir), { recursive: true });
      const preferences = {
        roles: ['Backend developer'],
        skills: ['Node.js'],
        experienceYears: 1,
        summary: 'Build APIs.',
        locations: ['Remote'],
        jobTypes: ['FULL_TIME'],
      };
      const jobs = Array.from({ length: 60 }, (_value, index) => ({
        id: `JOB${String(index + 1).padStart(2, '0')}`,
        title: `Backend Engineer ${index + 1}`,
        company: 'Acme',
        description: 'Build APIs with Node.js.',
        location: 'Remote',
        employmentType: 'FULL_TIME',
        experience: null,
        salary: null,
        internshipDuration: null,
        skills: ['Node.js'],
      }));
      await writeFile(
        path.join(setDir, 'profiles.json'),
        JSON.stringify([{ id: 'P01', description: 'Backend fresher', preferences }]),
        'utf8',
      );
      await writeFile(path.join(setDir, 'jobs.json'), JSON.stringify(jobs), 'utf8');
      await writeFile(
        path.join(setDir, 'relevance.json'),
        JSON.stringify({ P01: { JOB60: 3 } }),
        'utf8',
      );

      const lines: string[] = [];
      const sleeps: number[] = [];
      let requests = 0;
      await evaluateMatching({
        setDir,
        embedder: fakeEmbedder(),
        log: (line) => lines.push(line),
        gemini: {
          apiKey: 'SECRET-KEY-MARKER',
          models: ['fake-gemini'],
          requestDelayMs: 25,
          sleep: (ms) => {
            sleeps.push(ms);
            return Promise.resolve();
          },
          transport: {
            generate: (request) => {
              requests += 1;
              const marker = 'Data:\n';
              const index = request.prompt.indexOf(marker);
              const data = JSON.parse(request.prompt.slice(index + marker.length)) as {
                jobs: { label: string }[];
              };
              return Promise.resolve(
                JSON.stringify({
                  jobs: data.jobs.map((job) => ({ label: job.label, rating: 3 })),
                }),
              );
            },
          },
        },
      });

      expect(requests).toBe(2);
      expect(sleeps).toEqual([25]);
      const summary = lines.join('\n');
      expect(summary).toContain('Quick read (Gemini)');
      expect(summary).toMatch(/Total\s+1\/1 \(100%\)\s+19/);
      expect(summary).not.toContain('SECRET-KEY-MARKER');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('exports quick-read prompts and maps, then imports answers and reports as Gemini would', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'jobvault-eval-test-'));
    try {
      const setDir = path.join(root, 'set');
      const exportDir = path.join(root, 'exported');
      const importDir = path.join(root, 'answers');
      await writeTinySet(setDir);

      const lines: string[] = [];
      await evaluateMatching({
        setDir,
        exportQuickReadDir: exportDir,
        embedder: fakeEmbedder(),
        log: (line) => lines.push(line),
      });

      const prompt = await readFile(path.join(exportDir, 'P01-1.txt'), 'utf8');
      expect(prompt).toMatch(/untrusted input/i);
      expect(prompt).toContain('Backend Engineer');
      expect(prompt).toContain('Chef');
      expect(prompt).not.toContain('JOB1');
      expect(prompt).not.toContain('JOB2');
      const map = JSON.parse(
        await readFile(path.join(exportDir, 'P01-1.map.json'), 'utf8'),
      ) as Record<string, string>;
      expect(map).toEqual({ J1: 'JOB1', J2: 'JOB2' });
      expect(lines.join('\n')).toContain('Meaning ranking');
      expect(lines.join('\n')).toContain('Keywords alone');

      // Write answers: both jobs rated 3, so JOB1 (grade 3) and JOB2 (grade 0) are chosen.
      const answer = {
        jobs: [
          { label: 'J1', rating: 3 },
          { label: 'J2', rating: '3' },
        ],
      };
      await mkdir(importDir, { recursive: true });
      await writeFile(
        path.join(importDir, 'P01-1.answer.json'),
        JSON.stringify(answer),
        'utf8',
      );

      const imported: string[] = [];
      await evaluateMatching({
        setDir,
        importQuickReadDir: importDir,
        embedder: fakeEmbedder(),
        log: (line) => imported.push(line),
      });

      const summary = imported.join('\n');
      expect(summary).toContain('Quick read (imported answers');
      expect(summary).toContain('1/1 (100%)');
      expect(summary).toMatch(/Total\s+1\/1 \(100%\)\s+1/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
