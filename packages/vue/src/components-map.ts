/*
 * Canonical import/export map for every SFC. Used by the public barrel and the optional
 * global-registration plugin without introducing cycles.
 * 所有 SFC 的规范导入/导出映射。供公共出口与可选全局注册插件使用，避免循环依赖。
 */
import type { Component } from 'vue'
import YdConfigProvider from './components/config/YdConfigProvider/YdConfigProvider.vue'

import YdIcon from './components/primitives/YdIcon/YdIcon.vue'
import YdSpinner from './components/primitives/YdSpinner/YdSpinner.vue'
import YdButton from './components/primitives/YdButton/YdButton.vue'
import YdBadge from './components/primitives/YdBadge/YdBadge.vue'
import YdAvatar from './components/primitives/YdAvatar/YdAvatar.vue'
import YdTag from './components/primitives/YdTag/YdTag.vue'
import YdProgress from './components/primitives/YdProgress/YdProgress.vue'
import YdSkeleton from './components/primitives/YdSkeleton/YdSkeleton.vue'
import YdInput from './components/primitives/YdInput/YdInput.vue'
import YdTextarea from './components/primitives/YdTextarea/YdTextarea.vue'
import YdFormField from './components/primitives/YdFormField/YdFormField.vue'
import YdCheckbox from './components/primitives/YdCheckbox/YdCheckbox.vue'
import YdCheckboxGroup from './components/primitives/YdCheckboxGroup/YdCheckboxGroup.vue'
import YdRadio from './components/primitives/YdRadio/YdRadio.vue'
import YdRadioGroup from './components/primitives/YdRadioGroup/YdRadioGroup.vue'
import YdSwitch from './components/primitives/YdSwitch/YdSwitch.vue'

import YdAlert from './components/feedback/YdAlert/YdAlert.vue'
import YdEmptyState from './components/feedback/YdEmptyState/YdEmptyState.vue'
import YdErrorState from './components/feedback/YdErrorState/YdErrorState.vue'
import YdUnauthorizedState from './components/feedback/YdUnauthorizedState/YdUnauthorizedState.vue'
import YdLoadingState from './components/feedback/YdLoadingState/YdLoadingState.vue'
import YdStateShell from './components/feedback/YdStateShell/YdStateShell.vue'
import YdCard from './components/feedback/YdCard/YdCard.vue'
import YdStatCard from './components/feedback/YdStatCard/YdStatCard.vue'
import YdConfirmDialog from './components/feedback/YdConfirmDialog/YdConfirmDialog.vue'
import YdToastViewport from './components/feedback/YdToastViewport/YdToastViewport.vue'
import YdMessage from './components/feedback/YdMessage/YdMessage.vue'

import YdTooltip from './components/overlays/YdTooltip/YdTooltip.vue'
import YdPopover from './components/overlays/YdPopover/YdPopover.vue'
import YdDialog from './components/overlays/YdDialog/YdDialog.vue'
import YdDrawer from './components/overlays/YdDrawer/YdDrawer.vue'

import YdSelect from './components/forms/YdSelect/YdSelect.vue'
import YdSearchSelect from './components/forms/YdSearchSelect/YdSearchSelect.vue'
import YdTimePicker from './components/forms/YdTimePicker/YdTimePicker.vue'
import YdDatePicker from './components/forms/YdDatePicker/YdDatePicker.vue'
import YdSlider from './components/forms/YdSlider/YdSlider.vue'

import YdPagination from './components/data/YdPagination/YdPagination.vue'
import YdVirtualPagination from './components/data/YdVirtualPagination/YdVirtualPagination.vue'
import YdVirtualList from './components/data/YdVirtualList/YdVirtualList.vue'
import YdTable from './components/data/YdTable/YdTable.vue'
import YdVirtualTable from './components/data/YdVirtualTable/YdVirtualTable.vue'
import YdTransfer from './components/data/YdTransfer/YdTransfer.vue'
import YdChart from './components/data/YdChart/YdChart.vue'
import YdLogViewer from './components/data/YdLogViewer/YdLogViewer.vue'
import YdChatPanel from './components/data/YdChatPanel/YdChatPanel.vue'

import YdTabs from './components/navigation/YdTabs/YdTabs.vue'
import YdWizard from './components/navigation/YdWizard/YdWizard.vue'
import YdMenuTree from './components/navigation/YdMenuTree/YdMenuTree.vue'
import YdNavMenu from './components/navigation/YdNavMenu/YdNavMenu.vue'
import YdBreadcrumb from './components/navigation/YdBreadcrumb/YdBreadcrumb.vue'
import YdCommandPalette from './components/navigation/YdCommandPalette/YdCommandPalette.vue'

import YdLayout from './components/layout/YdLayout/YdLayout.vue'
import YdAppShell from './components/layout/YdAppShell/YdAppShell.vue'
import YdPageHeader from './components/layout/YdPageHeader/YdPageHeader.vue'
import YdPage from './components/layout/YdPage/YdPage.vue'
import YdRow from './components/layout/YdRow/YdRow.vue'
import YdCol from './components/layout/YdCol/YdCol.vue'

import YdCopyButton from './components/utilities/YdCopyButton/YdCopyButton.vue'
import YdLocaleSwitch from './components/utilities/YdLocaleSwitch/YdLocaleSwitch.vue'
import YdThemeSwitch from './components/utilities/YdThemeSwitch/YdThemeSwitch.vue'
import YdLogoutButton from './components/utilities/YdLogoutButton/YdLogoutButton.vue'
import YdTenantSwitch from './components/utilities/YdTenantSwitch/YdTenantSwitch.vue'

export {
  YdConfigProvider,
  YdIcon,
  YdSpinner,
  YdButton,
  YdBadge,
  YdAvatar,
  YdTag,
  YdProgress,
  YdSkeleton,
  YdInput,
  YdTextarea,
  YdFormField,
  YdCheckbox,
  YdCheckboxGroup,
  YdRadio,
  YdRadioGroup,
  YdSwitch,
  YdAlert,
  YdEmptyState,
  YdErrorState,
  YdUnauthorizedState,
  YdLoadingState,
  YdStateShell,
  YdCard,
  YdStatCard,
  YdConfirmDialog,
  YdToastViewport,
  YdMessage,
  YdTooltip,
  YdPopover,
  YdDialog,
  YdDialog as YdModal,
  YdDrawer,
  YdSelect,
  YdSearchSelect,
  YdTimePicker,
  YdDatePicker,
  YdSlider,
  YdPagination,
  YdVirtualPagination,
  YdVirtualList,
  YdTable,
  YdVirtualTable,
  YdTransfer,
  YdChart,
  YdLogViewer,
  YdChatPanel,
  YdTabs,
  YdWizard,
  YdMenuTree,
  YdNavMenu,
  YdBreadcrumb,
  YdCommandPalette,
  YdLayout,
  YdAppShell,
  YdPageHeader,
  YdPage,
  YdRow,
  YdCol,
  YdCopyButton,
  YdLocaleSwitch,
  YdThemeSwitch,
  YdLogoutButton,
  YdTenantSwitch,
}

export const ydComponents: Record<string, Component> = {
  YdConfigProvider,
  YdIcon,
  YdSpinner,
  YdButton,
  YdBadge,
  YdAvatar,
  YdTag,
  YdProgress,
  YdSkeleton,
  YdInput,
  YdTextarea,
  YdFormField,
  YdCheckbox,
  YdCheckboxGroup,
  YdRadio,
  YdRadioGroup,
  YdSwitch,
  YdAlert,
  YdEmptyState,
  YdErrorState,
  YdUnauthorizedState,
  YdLoadingState,
  YdStateShell,
  YdCard,
  YdStatCard,
  YdConfirmDialog,
  YdToastViewport,
  YdMessage,
  YdTooltip,
  YdPopover,
  YdDialog,
  YdModal: YdDialog,
  YdDrawer,
  YdSelect,
  YdSearchSelect,
  YdTimePicker,
  YdDatePicker,
  YdSlider,
  YdPagination,
  YdVirtualPagination,
  YdVirtualList,
  YdTable,
  YdVirtualTable,
  YdTransfer,
  YdChart,
  YdLogViewer,
  YdChatPanel,
  YdTabs,
  YdWizard,
  YdMenuTree,
  YdNavMenu,
  YdBreadcrumb,
  YdCommandPalette,
  YdLayout,
  YdAppShell,
  YdPageHeader,
  YdPage,
  YdRow,
  YdCol,
  YdCopyButton,
  YdLocaleSwitch,
  YdThemeSwitch,
  YdLogoutButton,
  YdTenantSwitch,
}