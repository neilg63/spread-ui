import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'convert', component: () => import('../views/ConvertView.vue'), meta: { label: 'Convert' } },
  { path: '/datasets', name: 'datasets', component: () => import('../views/DatasetsView.vue'), meta: { label: 'Datasets' } },
  { path: '/schemas', name: 'schemas', component: () => import('../views/SchemasView.vue'), meta: { label: 'Schemas' } },
  { path: '/settings', name: 'settings', component: () => import('../views/SettingsView.vue'), meta: { label: 'Settings' } },
  { path: '/privacy', name: 'privacy', component: () => import('../views/PrivacyView.vue'), meta: { label: 'Privacy' } },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

/** The title of the home page, as index.html has it; other pages put their own name first. */
const HOME_TITLE = 'Spread UI – turn a spreadsheet into a JSON API'
router.afterEach((to) => {
  document.title = to.name === 'convert' || !to.meta.label ? HOME_TITLE : `${String(to.meta.label)} – Spread UI`
})

export default router
