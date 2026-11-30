<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { signInLinks, signInProblem } from './lib/signIn'
import { useTheme } from './lib/theme'
import { useWorkspaceStore } from './stores/workspace'

const { theme, toggle: toggleTheme } = useTheme()
const workspace = useWorkspaceStore()
const route = useRoute()
const router = useRouter()

const signIn = computed(() => (workspace.account?.account === 'guest' ? signInLinks(workspace.account.login, route.fullPath) : []))
const profile = computed(() => workspace.account?.profile ?? null)
/** An account with a history of its own: anything but a guest. */
const signedIn = computed(() => !!workspace.account && workspace.account.account !== 'guest')
const signedInAs = computed(() => profile.value?.name || profile.value?.email || 'Signed in')

/** The API sends a failed sign-in back with `login_error` in the address: say so once, then tidy the address. */
const signInError = ref<string | null>(null)
onMounted(async () => {
  void workspace.loadAccount()
  await router.isReady()
  const reason = route.query.login_error
  if (typeof reason !== 'string') return
  signInError.value = signInProblem(reason)
  const { login_error: _, ...query } = route.query
  void router.replace({ query })
})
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
      <RouterLink v-if="signedIn" class="app-navbar-link" to="/datasets"><span class="icon"><i class="mdi mdi-database-outline" /></span><span>Datasets</span></RouterLink>
      <RouterLink v-if="signedIn" class="app-navbar-link" to="/schemas"><span class="icon"><i class="mdi mdi-file-tree-outline" /></span><span>Schemas</span></RouterLink>
      <RouterLink class="app-navbar-link" to="/settings"><span class="icon"><i class="mdi mdi-cog-outline" /></span><span>Settings</span></RouterLink>
      <a v-for="link in signIn" :key="link.provider" class="app-navbar-link app-sign-in" :href="link.href" :aria-label="`Sign in with ${link.name}`">
        <span class="icon"><i class="mdi" :class="link.icon" /></span><span>Sign in{{ signIn.length > 1 ? ` with ${link.name}` : '' }}</span>
      </a>
      <template v-if="profile">
        <span class="app-account" :title="profile.email ?? undefined">
          <img v-if="profile.avatar_uri" class="app-account-picture" :src="profile.avatar_uri" alt="" referrerpolicy="no-referrer" />
          <span class="app-account-name">{{ signedInAs }}</span>
        </span>
        <button type="button" class="app-navbar-link app-sign-out" aria-label="Sign out" @click="workspace.signOut()">
          <span class="icon"><i class="mdi mdi-logout" /></span><span>Sign out</span>
        </button>
      </template>
      <b-tooltip class="app-theme-switch" :label="theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'" position="is-left">
        <button type="button" class="app-theme-switch-button" :class="`is-${theme}`" :aria-label="theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
          {{ theme === 'dark' ? '☀' : '☾' }}
        </button>
      </b-tooltip>
    </div>
  </nav>
  <main class="app-main container is-fluid py-4">
    <b-notification v-if="signInError" class="app-sign-in-error" type="is-warning" role="alert" @close="signInError = null">{{ signInError }}</b-notification>
    <RouterView />
  </main>
  <footer class="app-footer">
    <RouterLink class="app-footer-link" to="/privacy">Privacy</RouterLink>
  </footer>
</template>
