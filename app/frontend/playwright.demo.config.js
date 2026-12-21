import {defineConfig} from '@playwright/test';
import fs from 'node:fs';
// Demo rehearsal (`npx playwright test -c playwright.demo.config.js`): the demo build (Vite dev, VITE_LESSONAI_DEMO=replay) against the real
// backend in replay mode, so the recorded LLM answers of 2026-12-03 go through the real executors and gate. No model is called.
// Vite proxies /api to 127.0.0.1:8000 (vite.config.js), so port 8000 must be free. Run with LESSONAI_CONFIG_DIR="$(mktemp -d)".
const localChrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const python=process.env.LESSONAI_TEST_PYTHON||'../backend/venv/bin/python';
export default defineConfig({
  testDir:'./e2e-demo',timeout:60000,workers:1,fullyParallel:false,
  reporter:[['list'],['html',{outputFolder:'playwright-report/demo',open:'never'}]],
  use:{baseURL:'http://localhost:5173',viewport:{width:1440,height:1000},trace:'retain-on-failure',screenshot:'only-on-failure',launchOptions:fs.existsSync(localChrome)?{executablePath:localChrome}:{}},
  webServer:[
    {command:`GEMINI_API_KEY= GROQ_API_KEY= OPENROUTER_API_KEY= LESSONAI_SELF_STUDY_PROVIDER=replay LESSONAI_SELF_STUDY_REPLAY_LATENCY=0 ${python} -m uvicorn lessonai.main:app --app-dir ../backend/src --host 127.0.0.1 --port 8000`,url:'http://127.0.0.1:8000/api/v1/health',reuseExistingServer:false,timeout:30000},
    {command:'VITE_LESSONAI_DEMO=replay npx vite --port 5173 --strictPort',url:'http://localhost:5173',reuseExistingServer:false,timeout:30000},
  ],
});
