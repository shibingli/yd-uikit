/*
 * Shared zoom controls for A2UI file and image previews.
 * A2UI 文件与图片预览共享的缩放控件。
 */
import {
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  formatPreviewZoom,
  stepPreviewZoom,
} from '@yd-uikit/headless'
import { YdButton } from '../primitives'
import { useYdI18n } from '../provider'

export interface A2uiPreviewZoomControlsProps {
  zoom: number
  onChange: (value: number) => void
}

export function A2uiPreviewZoomControls({ zoom, onChange }: A2uiPreviewZoomControlsProps) {
  const { t } = useYdI18n()
  return (
    <>
      <YdButton
        variant="ghost"
        tone="neutral"
        size="xs"
        iconOnly
        icon="zoom-out"
        disabled={zoom <= PREVIEW_ZOOM_MIN}
        aria-label={t('a2ui.preview_zoom_out')}
        title={t('a2ui.preview_zoom_out')}
        onClick={() => onChange(stepPreviewZoom(zoom, -1))}
      />
      <YdButton
        variant="ghost"
        tone="neutral"
        size="xs"
        aria-label={t('a2ui.preview_zoom_reset')}
        title={t('a2ui.preview_zoom_reset')}
        onClick={() => onChange(1)}
      >
        {formatPreviewZoom(zoom)}
      </YdButton>
      <YdButton
        variant="ghost"
        tone="neutral"
        size="xs"
        iconOnly
        icon="zoom-in"
        disabled={zoom >= PREVIEW_ZOOM_MAX}
        aria-label={t('a2ui.preview_zoom_in')}
        title={t('a2ui.preview_zoom_in')}
        onClick={() => onChange(stepPreviewZoom(zoom, 1))}
      />
    </>
  )
}
