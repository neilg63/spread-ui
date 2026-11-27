<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterLink, RouterView } from 'vue-router'
import { useTheme } from './lib/theme'
import { useWorkspaceStore } from './stores/workspace'

const { theme, toggle: toggleTheme } = useTheme()
const workspace = useWorkspaceStore()
onMounted(() => workspace.loadAccount())
</script>

<template>
  <nav class="app-navbar navbar is-dark" aria-label="Main">
    <div class="app-navbar-brand navbar-brand">
      <RouterLink class="app-navbar-title navbar-item" to="/">
        <span class="icon"><i class="mdi mdi-table-arrow-right" /></span>
        <strong>Spread UI</strong>
      </RouterLink>
      <h1 v-if="$route.meta.label" class="app-navbar-page-title view-title">{{ $route.meta.label }}</h1>
    </div>
    <div class="app-navbar-links">
      <RouterLink class="app-navbar-link" to="/"><span class="icon"><i class="mdi mdi-file-upload-outline" /></span><span>Convert</span></RouterLink>
      <RouterLink class="app-navbar-link" to="/settings"><span class="icon"><i class="mdi mdi-cog-outline" /></span><span>Settings</span></RouterLink>
      <b-tooltip class="app-theme-switch" :label="theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'" position="is-left">
        <button type="button" class="app-theme-switch-button" :class="`is-${theme}`" :aria-label="theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
          {{ theme === 'dark' ? '☀' : '☾' }}
        </button>
      </b-tooltip>
    </div>
  </nav>
  <main class="app-main container is-fluid py-4">
    <RouterView />
  </main>
  <footer class="app-footer">
    <RouterLink class="app-footer-link" to="/privacy">Privacy</RouterLink>
  </footer>
</template>
