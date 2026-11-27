/// <reference types="vite/client" />
import type { CrankoApi } from '../../shared/types'

declare global {
  interface Window {
    cranko: CrankoApi
  }
}
export {}
