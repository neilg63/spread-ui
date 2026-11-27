import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'convert', component: () => import('../views/ConvertView.vue'), meta: { label: 'Convert' } },
  { path: '/settings', name: 'settings', component: () => import('../views/SettingsView.vue'), meta: { label: 'Settings' } },
]

export default createRouter({
  history: createWebHistory(),
  routes,
})
