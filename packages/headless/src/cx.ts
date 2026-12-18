/*
 * Tiny class-name combiner with no runtime dependency.
 * 无运行时依赖的轻量类名合并器。
 */
export type ClassValue =
  | string
  | number
  | null
  | undefined
  | false
  | Record<string, boolean | null | undefined>
  | ClassValue[]

export function cx(...values: ClassValue[]): string {
  const out: string[] = []
  for (const value of values) {
    if (!value) continue
    if (typeof value === 'string' || typeof value === 'number') {
      out.push(String(value))
      continue
    }
    if (Array.isArray(value)) {
      const nested = cx(...value)
      if (nested) out.push(nested)
      continue
    }
    for (const [key, enabled] of Object.entries(value)) {
      if (enabled) out.push(key)
    }
  }
  return out.join(' ')
}