/*
 * A2UI FilePreview extension. Previews images, PDFs and plain text inline, with zoom and a
 * near-fullscreen dialog. PDFs use the browser's embedded viewer; no PDF runtime is bundled.
 * A2UI FilePreview 扩展。在消息内预览图片、PDF 与纯文本，支持缩放与近全屏对话框。
 * PDF 使用浏览器内置查看器，不打包任何 PDF 运行时。
 */
import {
  formatPreviewZoom,
  isSafeLinkUrl,
  previewFileName,
  previewPdfUrl,
  readPreviewText,
  resolvePreviewKind,
  safeMediaUrl,
  type PreviewKind,
} from '@yd-uikit/headless'
import { useEffect, useMemo, useRef, useState } from 'react'
import { YdIcon } from '../icon'
import { YdButton } from '../primitives'
import { YdDialog } from '../overlays'
import { useYdI18n } from '../provider'
import { A2uiPreviewBody } from './A2uiPreviewBody'
import { A2uiPreviewZoomControls } from './A2uiPreviewControls'

export interface A2uiFilePreviewProps {
  url: string
  name?: string
  /** Explicit MIME type; otherwise inferred from the name or URL. | 显式 MIME 类型；缺省时从名称或 URL 推断。 */
  mimeType?: string
  description?: string
  /** Inline preview height in pixels. | 消息内预览高度（像素）。 */
  height?: number
}

interface TextState {
  loading: boolean
  failed: boolean
  truncated: boolean
  text: string
}

function OpenOriginalLink({ href }: { href: string }) {
  const { t } = useYdI18n()
  return (
    <a
      className="yd-btn"
      data-variant="ghost"
      data-tone="neutral"
      data-size="xs"
      data-icon-only="true"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('a2ui.preview_open')}
      title={t('a2ui.preview_open')}
    >
      <YdIcon name="external-link" size={14} decorative />
    </a>
  )
}

export function A2uiFilePreview({
  url,
  name = '',
  mimeType = '',
  description = '',
  height = 320,
}: A2uiFilePreviewProps) {
  const { t } = useYdI18n()
  const safeUrl = useMemo(() => safeMediaUrl(url), [url])
  const kind = useMemo<PreviewKind>(() => {
    if (!safeUrl) return 'unsupported'
    return resolvePreviewKind({ url, mimeType, name })
  }, [safeUrl, url, mimeType, name])
  const displayName = useMemo(() => previewFileName({ name, url }), [name, url])
  const openable = useMemo(() => isSafeLinkUrl(url), [url])
  // Fit the page to the (width-scaled) frame and keep the native viewer's outline closed.
  // 让页面适应（已按宽度缩放的）框架，并保持原生查看器目录默认收起。
  const pdfUrl = useMemo(() => previewPdfUrl(safeUrl), [safeUrl])
  const inlineHeight = useMemo(() => {
    const value = Math.floor(height)
    return Number.isFinite(value) ? Math.min(800, Math.max(160, value)) : 320
  }, [height])
  const zoomable = kind !== 'unsupported' && Boolean(safeUrl)

  const [zoom, setZoom] = useState(1)
  const [maximized, setMaximized] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const [pdfLoading, setPdfLoading] = useState(false)
  const [textReload, setTextReload] = useState(0)
  const [textState, setTextState] = useState<TextState>({
    loading: false,
    failed: false,
    truncated: false,
    text: '',
  })
  const pdfTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setZoom(1)
    setMaximized(false)
    setImageFailed(false)
  }, [url, mimeType, name])

  useEffect(() => {
    if (kind !== 'pdf') {
      setPdfLoading(false)
      return
    }
    setPdfLoading(true)
    // A viewer that never fires `load` must not leave an endless spinner.
    // 永不触发 `load` 的查看器不应留下永久加载状态。
    const timer = setTimeout(() => {
      setPdfLoading(false)
      pdfTimer.current = null
    }, 2500)
    pdfTimer.current = timer
    return () => {
      clearTimeout(timer)
      pdfTimer.current = null
    }
  }, [kind, safeUrl])

  useEffect(() => {
    if (kind !== 'text' || !safeUrl) {
      setTextState({ loading: false, failed: false, truncated: false, text: '' })
      return
    }
    const controller = new AbortController()
    let active = true
    setTextState({ loading: true, failed: false, truncated: false, text: '' })
    readPreviewText(safeUrl, { signal: controller.signal })
      .then((result) => {
        if (!active) return
        setTextState({
          loading: false,
          failed: false,
          truncated: result.truncated,
          text: result.text,
        })
      })
      .catch((error: { name?: string }) => {
        if (!active || error?.name === 'AbortError') return
        setTextState({ loading: false, failed: true, truncated: false, text: '' })
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [kind, safeUrl, textReload])

  const retry = (): void => {
    if (kind === 'image') {
      setImageFailed(false)
      return
    }
    if (kind === 'text') setTextReload((value) => value + 1)
  }

  const handlePdfLoad = (): void => {
    if (pdfTimer.current) clearTimeout(pdfTimer.current)
    pdfTimer.current = null
    setPdfLoading(false)
  }

  return (
    <div
      className="yd-file-preview"
      data-preview-kind={kind}
      data-preview-zoom={zoom}
      role="group"
      aria-label={displayName || t('a2ui.file_preview')}
    >
      <div className="yd-file-preview-toolbar" role="toolbar" aria-label={t('a2ui.file_preview')}>
        <span className="yd-file-preview-name" title={displayName || t('a2ui.file_preview')}>
          {displayName || t('a2ui.file_preview')}
        </span>
        {zoomable ? <A2uiPreviewZoomControls zoom={zoom} onChange={setZoom} /> : null}
        <YdButton
          variant="ghost"
          tone="neutral"
          size="xs"
          iconOnly
          icon="maximize-2"
          aria-label={t('a2ui.preview_maximize')}
          title={t('a2ui.preview_maximize')}
          aria-expanded={maximized}
          onClick={() => setMaximized(true)}
        />
        {openable ? <OpenOriginalLink href={safeUrl} /> : null}
      </div>

      {maximized ? null : (
        <A2uiPreviewBody
          kind={kind}
          url={safeUrl}
          pdfUrl={pdfUrl}
          name={displayName}
          description={description}
          zoom={zoom}
          height={inlineHeight}
          loading={textState.loading}
          error={textState.failed}
          truncated={textState.truncated}
          text={textState.text}
          pdfLoading={pdfLoading}
          imageFailed={imageFailed}
          onRetry={retry}
          onImageLoad={() => setImageFailed(false)}
          onImageError={() => setImageFailed(true)}
          onPdfLoad={handlePdfLoad}
        />
      )}
      <span className="sr-only" aria-live="polite">
        {t('a2ui.preview_zoom_level', { percent: formatPreviewZoom(zoom) })}
      </span>

      <YdDialog
        open={maximized}
        onOpenChange={setMaximized}
        title={displayName || t('a2ui.file_preview')}
        size="xl"
        panelClass="yd-file-preview-dialog"
      >
        <div
          className="yd-file-preview-dialog-toolbar"
          role="toolbar"
          aria-label={t('a2ui.file_preview')}
        >
          {zoomable ? <A2uiPreviewZoomControls zoom={zoom} onChange={setZoom} /> : null}
          <span className="flex-1" />
          <YdButton
            variant="ghost"
            tone="neutral"
            size="xs"
            iconOnly
            icon="minimize-2"
            aria-label={t('a2ui.preview_restore')}
            title={t('a2ui.preview_restore')}
            onClick={() => setMaximized(false)}
          />
          {openable ? <OpenOriginalLink href={safeUrl} /> : null}
        </div>
        <A2uiPreviewBody
          fill
          kind={kind}
          url={safeUrl}
          pdfUrl={pdfUrl}
          name={displayName}
          description={description}
          zoom={zoom}
          loading={textState.loading}
          error={textState.failed}
          truncated={textState.truncated}
          text={textState.text}
          pdfLoading={pdfLoading}
          imageFailed={imageFailed}
          onRetry={retry}
          onImageLoad={() => setImageFailed(false)}
          onImageError={() => setImageFailed(true)}
          onPdfLoad={handlePdfLoad}
        />
      </YdDialog>
    </div>
  )
}
