/*
 * Optional preview for A2UI Image: keeps the inline image and opens a zoomable lightbox.
 * A2UI Image 的可选预览：保留消息内图片，并打开可缩放的灯箱。
 */
import { formatPreviewZoom } from '@yd-uikit/headless'
import { useState, type ReactNode } from 'react'
import { YdIcon } from '../icon'
import { YdButton } from '../primitives'
import { YdDialog } from '../overlays'
import { useYdI18n } from '../provider'
import { A2uiPreviewBody } from './A2uiPreviewBody'
import { A2uiPreviewZoomControls } from './A2uiPreviewControls'

export interface A2uiImagePreviewProps {
  url: string
  name?: string
  alt?: string
  children: ReactNode
}

export function A2uiImagePreview({ url, name = '', alt = '', children }: A2uiImagePreviewProps) {
  const { t } = useYdI18n()
  const [open, setOpen] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [imageFailed, setImageFailed] = useState(false)
  const label = name || alt || t('a2ui.preview_image')

  return (
    <>
      <button
        type="button"
        className="yd-a2ui-image-trigger"
        aria-label={t('a2ui.preview_image')}
        title={t('a2ui.preview_image')}
        onClick={() => setOpen(true)}
      >
        {children}
        <span className="yd-a2ui-image-badge" aria-hidden="true">
          <YdIcon name="maximize-2" size={12} decorative />
        </span>
      </button>

      <YdDialog
        open={open}
        onOpenChange={setOpen}
        title={label}
        size="xl"
        panelClass="yd-file-preview-dialog"
      >
        <div
          className="yd-file-preview-dialog-toolbar"
          role="toolbar"
          aria-label={t('a2ui.preview_image')}
        >
          <A2uiPreviewZoomControls zoom={zoom} onChange={setZoom} />
          <span className="flex-1" />
          <YdButton
            variant="ghost"
            tone="neutral"
            size="xs"
            iconOnly
            icon="minimize-2"
            aria-label={t('a2ui.preview_restore')}
            title={t('a2ui.preview_restore')}
            onClick={() => setOpen(false)}
          />
        </div>
        <A2uiPreviewBody
          fill
          kind="image"
          url={url}
          name={name}
          description={alt}
          zoom={zoom}
          imageFailed={imageFailed}
          onRetry={() => setImageFailed(false)}
          onImageLoad={() => setImageFailed(false)}
          onImageError={() => setImageFailed(true)}
        />
        <span className="sr-only" aria-live="polite">
          {t('a2ui.preview_zoom_level', { percent: formatPreviewZoom(zoom) })}
        </span>
      </YdDialog>
    </>
  )
}
