import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import AbmlPreview from './components/AbmlPreview.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('AbmlPreview', AbmlPreview)
  },
} satisfies Theme
