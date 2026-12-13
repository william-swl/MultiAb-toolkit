import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import AbmlPreview from './components/AbmlPreview.vue'
import AnnotatedShot from './components/AnnotatedShot.vue'
import BenchmarkBars from './components/BenchmarkBars.vue'
import ScienceDiagram from './components/ScienceDiagram.vue'
import TopologyShowcase from './components/TopologyShowcase.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('AbmlPreview', AbmlPreview)
    app.component('AnnotatedShot', AnnotatedShot)
    app.component('BenchmarkBars', BenchmarkBars)
    app.component('ScienceDiagram', ScienceDiagram)
    app.component('TopologyShowcase', TopologyShowcase)
  },
} satisfies Theme
