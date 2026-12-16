// Screen capture + local OCR (Windows.Media.Ocr through resources/ocr.ps1). The overlay is capture-excluded,
// so it never covers the problem text in the screenshot.
import { app, desktopCapturer, screen, type Display, type NativeImage } from 'electron'
import { execFile } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The display under the mouse: where the coding problem most likely is. */
export const cursorDisplay = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint())

export async function captureDisplay(d: Display): Promise<NativeImage> {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) },
  })
  return (sources.find((s) => s.display_id === String(d.id)) ?? sources[0]).thumbnail
}

export async function ocr(img: NativeImage): Promise<string> {
  if (process.platform !== 'win32') throw new Error('Screen OCR is Windows-only for now.')
  const { width, height } = img.getSize()
  // Windows OCR misreads small UI text; a 2x upscale fixes most of it. Engine limit is 10000 px.
  const f = Math.min(2, 10000 / Math.max(width, height))
  const big = f > 1 ? img.resize({ width: Math.round(width * f), quality: 'best' }) : img
  const file = join(tmpdir(), `copilot-ocr-${process.pid}-${Date.now()}.png`)
  writeFileSync(file, big.toPNG())
  const script = join(app.getAppPath(), 'resources', 'ocr.ps1')
  try {
    return await new Promise<string>((resolve, reject) =>
      execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Path', file],
        { windowsHide: true, timeout: 20000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).trim().split('\n').pop())) : resolve(stdout.trim()))
      )
    )
  } finally {
    rmSync(file, { force: true }) // the screenshot never stays on disk
  }
}
