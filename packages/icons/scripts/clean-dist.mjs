/*
 * Remove stale build output before packaging so deleted sources never ship.
 * 发布前清理旧构建产物，避免已删除源码残留。
 */
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'

rmSync(resolve('dist'), { recursive: true, force: true })