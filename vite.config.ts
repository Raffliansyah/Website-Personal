import { defineConfig, loadEnv } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { developmentRuntime } from './server/http/local-publication-plugin.ts'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => ({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    ...(command === 'serve' ? [developmentRuntime({ ...loadEnv(mode, process.cwd(), ''), ...process.env })] : []),
  ],
}))
