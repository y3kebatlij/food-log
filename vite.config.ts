import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // Relative paths, so the build works at the GitHub Pages sub-path (/food-log/).
  base: './',
})
