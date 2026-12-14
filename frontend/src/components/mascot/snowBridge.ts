export interface LiveSnowFlake {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  r: number
}

export interface SnowBridgeProvider {
  isEnabled: () => boolean
  getFlakes: () => LiveSnowFlake[]
  consumeFlake: (id: number, x: number, y: number) => void
  brushSnow: (nodeId: string, screenX: number, radiusPx: number, strength: number) => void
  carveImprint: (nodeId: string, screenX: number, widthPx: number) => void
}

let activeProvider: SnowBridgeProvider | null = null

export const snowBridge = {
  register(provider: SnowBridgeProvider): void {
    activeProvider = provider
  },

  unregister(provider: SnowBridgeProvider): void {
    if (activeProvider === provider) {
      activeProvider = null
    }
  },

  isEnabled(): boolean {
    return activeProvider ? activeProvider.isEnabled() : false
  },

  getFlakes(): LiveSnowFlake[] {
    return activeProvider ? activeProvider.getFlakes() : []
  },

  consumeFlake(id: number, x: number, y: number): void {
    if (activeProvider) {
      activeProvider.consumeFlake(id, x, y)
    }
  },

  brushSnow(nodeId: string, screenX: number, radiusPx: number, strength: number): void {
    if (activeProvider) {
      activeProvider.brushSnow(nodeId, screenX, radiusPx, strength)
    }
  },

  carveImprint(nodeId: string, screenX: number, widthPx: number): void {
    if (activeProvider) {
      activeProvider.carveImprint(nodeId, screenX, widthPx)
    }
  },
}
