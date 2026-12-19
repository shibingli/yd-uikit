<script lang="ts">
/*
 * Offline Iconify icon wrapper. The SVG body is curated local data, never user input.
 * 离线 Iconify 图标封装。SVG 主体为精选本地数据，绝非用户输入。
 */
import { renderYdIcon, type YdIconName } from '@yd-uikit/icons'
import { computed, defineComponent, h, type PropType } from 'vue'

export default defineComponent({
  name: 'YdIcon',
  inheritAttrs: false,
  props: {
    name: { type: String as PropType<YdIconName | string>, required: true },
    size: { type: [Number, String] as PropType<number | string>, default: '1em' },
    title: { type: String, default: undefined },
    decorative: { type: Boolean, default: true },
    strokeWidth: { type: Number, default: undefined },
    color: { type: String, default: undefined },
  },
  setup(props, { attrs }) {
    const rendered = computed(() =>
      renderYdIcon(props.name, {
        size: props.size,
        title: props.title,
        decorative: props.decorative || !props.title,
        strokeWidth: props.strokeWidth,
        color: props.color,
        className: typeof attrs.class === 'string' ? attrs.class : undefined,
      }),
    )
    return () => {
      const icon = rendered.value
      if (!icon) {
        return h(
          'span',
          {
            ...attrs,
            class: ['yd-icon-missing', attrs.class],
            'aria-hidden': 'true',
            'data-icon': props.name,
          },
          '',
        )
      }
      const { class: iconClass, ...iconAttrs } = icon.attributes
      return h(
        'svg',
        {
          ...iconAttrs,
          ...attrs,
          class: [iconClass, attrs.class],
        },
        [
          ...(props.title ? [h('title', props.title)] : []),
          h('g', { innerHTML: icon.body }),
        ],
      )
    }
  },
})
</script>
