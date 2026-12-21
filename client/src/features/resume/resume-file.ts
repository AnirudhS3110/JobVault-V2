export const RESUME_MAX_BYTES = 5_242_880

export type ResumeFileProblem = 'empty' | 'not-pdf' | 'too-large'

function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
}

/** The quick checks the browser can make before sending a file; the server checks the bytes too. */
export function checkResumeFile(file: File): ResumeFileProblem | null {
  if (!isPdfFile(file)) return 'not-pdf'
  if (file.size === 0) return 'empty'
  if (file.size > RESUME_MAX_BYTES) return 'too-large'
  return null
}
