import type { Plugin } from '../types'
import en from './en.json'
import fr from './fr.json'
import { WrappedSettingsPanel } from './Settings'
import type { WrappedSettings } from './types'
import './wrapped.css'

export const wrappedPlugin: Plugin<WrappedSettings> = {
  id: 'wrapped',
  titleKey: 'wrapped.plugin.title',
  descriptionKey: 'wrapped.plugin.description',
  messages: { en, fr },
  Settings: WrappedSettingsPanel,
}
