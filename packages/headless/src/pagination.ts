/*
 * Pagination model used by regular and high-performance pagers.
 * 常规与高性能分页器共用的分页模型。
 */

export interface PaginationOptions {
  page: number
  pageCount: number
  siblingCount?: number
  boundaryCount?: number
}

export interface PaginationItem {
  type: 'page' | 'ellipsis'
  page?: number
  key: string
}

export function getPageCount(total: number, pageSize: number): number {
  if (!Number.isFinite(total) || !Number.isFinite(pageSize) || pageSize <= 0) return 0
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize))
}

export function clampPage(page: number, pageCount: number): number {
  if (!Number.isFinite(page)) return 1
  return Math.min(Math.max(1, Math.floor(page)), Math.max(1, pageCount))
}

/**
 * Builds a compact page list with stable keys. Gaps of one page are filled instead of
 * showing a useless ellipsis; larger gaps use a single ellipsis.
 * 生成带稳定键的紧凑页码列表。仅缺一页时直接补页，不显示无意义省略号；更大间隔使用一个省略号。
 */
export function buildPaginationItems(options: PaginationOptions): PaginationItem[] {
  const pageCount = Math.max(0, Math.floor(options.pageCount))
  if (pageCount === 0) return []
  const siblingCount = Math.max(0, Math.floor(options.siblingCount ?? 1))
  const boundaryCount = Math.max(0, Math.floor(options.boundaryCount ?? 1))
  const page = clampPage(options.page, pageCount)
  const pages = new Set<number>()

  for (let index = 1; index <= Math.min(boundaryCount, pageCount); index += 1) {
    pages.add(index)
  }
  for (
    let index = Math.max(1, pageCount - boundaryCount + 1);
    index <= pageCount;
    index += 1
  ) {
    pages.add(index)
  }
  for (
    let index = Math.max(1, page - siblingCount);
    index <= Math.min(pageCount, page + siblingCount);
    index += 1
  ) {
    pages.add(index)
  }

  const sorted = [...pages].sort((left, right) => left - right)
  const items: PaginationItem[] = []
  let previous = 0
  for (const current of sorted) {
    const gap = current - previous
    if (previous > 0 && gap === 2) {
      items.push({ type: 'page', page: previous + 1, key: `page-${previous + 1}` })
    } else if (previous > 0 && gap > 2) {
      items.push({ type: 'ellipsis', key: `ellipsis-${previous}-${current}` })
    }
    items.push({ type: 'page', page: current, key: `page-${current}` })
    previous = current
  }
  return items
}

/** Page window for cursor or infinite lists: keeps the active page centred. */
export function getPageWindow(page: number, pageCount: number, size = 5): number[] {
  const count = Math.max(1, Math.min(pageCount, size))
  const start = Math.max(1, Math.min(page - Math.floor(count / 2), pageCount - count + 1))
  return Array.from({ length: count }, (_, index) => start + index)
}