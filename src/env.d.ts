/// <reference types="vite/client" />
import type { TarotBridge } from '@shared/ipc'
declare global { interface Window { tarot: TarotBridge } }
export {}
