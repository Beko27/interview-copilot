import { contextBridge, ipcRenderer } from 'electron'

const api = {
  invoke: (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
  on: (channel: string, cb: (...args: any[]) => void) => {
    const fn = (_e: unknown, ...args: any[]) => cb(...args)
    ipcRenderer.on(channel, fn)
    return () => {
      ipcRenderer.off(channel, fn)
    }
  },
  sendAudio: (source: 0 | 1, pcm: ArrayBuffer) => ipcRenderer.send('audio:utterance', source, pcm),
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
