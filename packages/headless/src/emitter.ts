/*
 * Minimal typed event emitter used by controllers.
 * 控制器使用的轻量类型化事件发射器。
 */
export type EventMap = Record<string, unknown[]>
type Handler<T> = T extends unknown[] ? (...args: T) => void : never

export class Emitter<Events extends EventMap> {
  private handlers: { [Key in keyof Events]?: Set<Handler<Events[Key]>> } = {}

  on<Key extends keyof Events>(event: Key, handler: Handler<Events[Key]>): () => void {
    const set = (this.handlers[event] ??= new Set()) as Set<Handler<Events[Key]>>
    set.add(handler)
    return () => this.off(event, handler)
  }

  once<Key extends keyof Events>(event: Key, handler: Handler<Events[Key]>): () => void {
    const wrapped = ((...args: Events[Key]) => {
      this.off(event, wrapped as Handler<Events[Key]>)
      ;(handler as (...values: Events[Key]) => void)(...args)
    }) as Handler<Events[Key]>
    return this.on(event, wrapped)
  }

  off<Key extends keyof Events>(event: Key, handler: Handler<Events[Key]>): void {
    this.handlers[event]?.delete(handler)
  }

  emit<Key extends keyof Events>(event: Key, ...args: Events[Key]): void {
    const set = this.handlers[event]
    if (!set) return
    for (const handler of [...set]) {
      ;(handler as (...values: Events[Key]) => void)(...args)
    }
  }

  hasListeners(event: keyof Events): boolean {
    return (this.handlers[event]?.size ?? 0) > 0
  }

  clear(): void {
    this.handlers = {}
  }
}