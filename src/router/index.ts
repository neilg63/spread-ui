import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'convert', component: () => import('../views/ConvertView.vue'), meta: { label: 'Convert' } },
  { path: '/datasets', name: 'datasets', component: () => import('../views/DatasetsView.vue'), meta: { label: 'Datasets' } },
  { path: '/settings', name: 'settings', component: () => import('../views/SettingsView.vue'), meta: { label: 'Settings' } },
  { path: '/privacy', name: 'privacy', component: () => import('../views/PrivacyView.vue'), meta: { label: 'Privacy' } },
]

export default createRouter({
  history: createWebHistory(),
  routes,
})
