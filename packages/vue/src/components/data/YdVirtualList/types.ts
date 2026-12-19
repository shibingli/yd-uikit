/*
 * Virtual list public types shared by the active-item contract.
 * 虚拟列表活动项契约的公共类型。
 */
export interface YdVirtualListActiveItem<T> {
  /** Flat index in the caller-provided items array. | 调用方 items 数组中的下标。 */
  index: number
  /** Stable DOM id of the mounted row. | 已挂载行元素的稳定 DOM ID。 */
  id: string
  /** Item value at the index. | 该下标对应的数据项。 */
  item: T
}