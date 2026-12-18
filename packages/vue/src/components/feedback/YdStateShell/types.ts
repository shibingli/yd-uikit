/*
 * Content state contract used by pages and data surfaces.
 * 页面与数据界面使用的内容状态契约。
 */
export type YdContentState =
  | 'loading'
  | 'error'
  | 'empty'
  | 'partial'
  | 'unauthorized'
  | 'success'