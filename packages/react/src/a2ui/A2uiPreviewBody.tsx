/*
 * Shared preview viewport for FilePreview and the Image lightbox.
 * Renders images, PDFs, plain text and explicit degradation states without HTML injection.
 * FilePreview 与图片灯箱共享的预览视口。
 * 渲染图片、PDF、纯文本与显式降级状态，不注入 HTML。
 */
import type { PreviewKind } from '@yd-uikit/headless'
import { YdButton, YdSpinner } from '../primitives'
import { useYdI18n } from '../provider'
import { applyYdStyle, type YdStyleMap } from '../style'

export interface A2uiPreviewBodyProps {
  kind: PreviewKind
  url: string
  pdfUrl?: string
  name?: string
  description?: string
  zoom: number
  height?: number
  /** Fill the parent instead of applying the inline height. | 填充父容器，而不是使用内联高度。 */
  fill?: boolean
  loading?: boolean
  error?: boolean
  truncated?: boolean
  text?: string
  pdfLoading?: boolean
  imageFailed?: boolean
  onRetry?: () => void
  onImageLoad?: () => void
  onImageError?: () => void
  onPdfLoad?: () => void
}

export function A2uiPreviewBody({
  kind,
  url,
  pdfUrl = '',
  name = '',
  description = '',
  zoom,
  height = 320,
  fill = false,
  loading = false,
  error = false,
  truncated = false,
  text = '',
  pdfLoading = false,
  imageFailed = false,
  onRetry,
  onImageLoad,
  onImageError,
  onPdfLoad,
}: A2uiPreviewBodyProps) {
  const { t } = useYdI18n()
  const viewportStyle: YdStyleMap | null = fill ? null : { height: `${height}px` }
  const imageStyle: YdStyleMap = { width: `${zoom * 100}%` }
  const stageStyle: YdStyleMap = { width: `${zoom * 100}%` }
  // Text zoom changes the font size so glyphs stay crisp and lines reflow inside the viewport.
  // 文本缩放调整字号，使字形保持清晰并在视口内重新换行。
  const textStyle: YdStyleMap = { fontSize: `${0.8125 * zoom}rem` }

  return (
    <div
      className="yd-file-preview-viewport"
      ref={(node) => applyYdStyle(node, viewportStyle)}
      data-preview-kind={kind}
      data-preview-zoom={zoom}
      data-preview-truncated={truncated || undefined}
      role="group"
      tabIndex={kind === 'pdf' ? undefined : 0}
      aria-label={name || t('a2ui.file_preview')}
    >
      {kind === 'image' ? (
        imageFailed ? (
          <div className="yd-file-preview-state" role="alert">
            <span>{t('a2ui.preview_load_failed')}</span>
            <YdButton variant="outline" tone="neutral" size="xs" onClick={onRetry}>
              {t('common.retry')}
            </YdButton>
          </div>
        ) : (
          <img
            src={url}
            alt={description || name || t('a2ui.image_alt')}
            className="yd-file-preview-image"
            ref={(node) => applyYdStyle(node, imageStyle)}
            decoding="async"
            onLoad={onImageLoad}
            onError={onImageError}
          />
        )
      ) : kind === 'pdf' ? (
        <>
          <div className="yd-file-preview-stage" ref={(node) => applyYdStyle(node, stageStyle)}>
            <iframe
              src={pdfUrl || url}
              className="yd-file-preview-frame"
              title={name || t('a2ui.file_preview')}
              referrerPolicy="no-referrer"
              onLoad={onPdfLoad}
            />
          </div>
          {pdfLoading ? (
            <div className="yd-file-preview-overlay" role="status">
              <YdSpinner size={16} />
              {t('a2ui.preview_loading')}
            </div>
          ) : null}
        </>
      ) : kind === 'text' ? (
        loading ? (
          <div className="yd-file-preview-state" role="status">
            <YdSpinner size={16} />
            {t('a2ui.preview_loading')}
          </div>
        ) : error ? (
          <div className="yd-file-preview-state" role="alert">
            <span>{t('a2ui.preview_load_failed')}</span>
            <YdButton variant="outline" tone="neutral" size="xs" onClick={onRetry}>
              {t('common.retry')}
            </YdButton>
          </div>
        ) : (
          <>
            {truncated ? (
              <p className="yd-file-preview-note">{t('a2ui.preview_truncated')}</p>
            ) : null}
            <pre className="yd-file-preview-text" ref={(node) => applyYdStyle(node, textStyle)}>
              {text}
            </pre>
          </>
        )
      ) : (
        <div className="yd-file-preview-state" role="status">
          {t('a2ui.preview_unsupported')}
        </div>
      )}
    </div>
  )
}
