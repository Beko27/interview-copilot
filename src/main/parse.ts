import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

/** Reads a resume or prep file (PDF, DOCX, or text) to plain text. Local only. */
export async function fileToText(path: string): Promise<string> {
  const ext = extname(path).toLowerCase()
  const buf = await readFile(path)
  if (ext === '.pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf')
    const pdf = await getDocumentProxy(new Uint8Array(buf))
    const { text } = await extractText(pdf, { mergePages: true })
    return tidy(text)
  }
  if (ext === '.docx') {
    const mammoth = await import('mammoth')
    const { value } = await mammoth.extractRawText({ buffer: buf })
    return tidy(value)
  }
  return tidy(buf.toString('utf8'))
}

const tidy = (s: string) =>
  s
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
