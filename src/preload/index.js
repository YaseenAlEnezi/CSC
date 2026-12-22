import { contextBridge, ipcRenderer } from 'electron'
import { createBridge } from '../shared/bridge.js'

contextBridge.exposeInMainWorld('csc', createBridge(ipcRenderer))
