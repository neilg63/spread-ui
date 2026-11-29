import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue()],
  // 5173 is the Vite default, which a sibling project's dev server may already hold.
  server: { port: 5175 },
})
