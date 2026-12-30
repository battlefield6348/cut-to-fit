import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: true,
  use: {
    actionTimeout: 10_000, baseURL: 'http://localhost:4173/', viewport: { width: 1440, height: 810 },
    // macOS 上使用 GPU；軟體繪圖會讓長流程測試慢上數倍
    launchOptions: { args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] },
  },
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173/', timeout: 60_000 },
})
