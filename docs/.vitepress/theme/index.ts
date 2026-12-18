import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import PlipHome from './components/PlipHome.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('PlipHome', PlipHome)
  }
} satisfies Theme
