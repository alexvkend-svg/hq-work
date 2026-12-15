export interface CardSnowTarget {
  nodeId: string
  getElement: () => HTMLElement | null
  deposit: (normX: number, amount: number, maxPile: number) => void
  brush: (normX: number, radiusNorm: number, strength: number) => number // returns removed amount
  shakeAll: () => number
}

const targets = new Map<string, CardSnowTarget>()

export const cardSnowBus = {
  register(target: CardSnowTarget): void {
    targets.set(target.nodeId, target)
  },

  unregister(nodeId: string): void {
    targets.delete(nodeId)
  },

  getAll(): CardSnowTarget[] {
    return Array.from(targets.values())
  },

  get(nodeId: string): CardSnowTarget | undefined {
    return targets.get(nodeId)
  },

  deposit(nodeId: string, normX: number, amount: number, maxPile: number): void {
    targets.get(nodeId)?.deposit(normX, amount, maxPile)
  },

  brush(nodeId: string, normX: number, radiusNorm: number, strength: number): number {
    return targets.get(nodeId)?.brush(normX, radiusNorm, strength) ?? 0
  },

  shakeAll(): Array<{ el: HTMLElement; removed: number }> {
    const bursts: Array<{ el: HTMLElement; removed: number }> = []
    for (const t of targets.values()) {
      const removed = t.shakeAll()
      const el = t.getElement()
      if (removed > 0.2 && el) {
        bursts.push({ el, removed })
      }
    }
    return bursts
  },
}
