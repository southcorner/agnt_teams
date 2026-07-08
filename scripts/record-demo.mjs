/**
 * Records web/demo.html to an MP4 (1920x1080) for the website.
 * Usage: node scripts/record-demo.mjs
 * Output: demo/agnt_teams-demo.mp4 (+ the raw .webm)
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ffmpeg = require('ffmpeg-static');

const outDir = path.resolve('demo');
fs.mkdirSync(outDir, { recursive: true });

console.log('Launching browser…');
const browser = await chromium.launch({
  args: ['--force-device-scale-factor=1', '--hide-scrollbars', '--disable-gpu-vsync'],
});
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: outDir, size: { width: 1920, height: 1080 } },
});
const page = await ctx.newPage();

const demoUrl = pathToFileURL(path.resolve('web/demo.html')).href;
console.log('Recording', demoUrl);
await page.goto(demoUrl);
await page.waitForFunction('window.__demoDone === true', null, { timeout: 240000 });
await page.waitForTimeout(500);

const video = page.video();
await ctx.close();
const webmPath = await video.path();
await browser.close();
console.log('Raw capture:', webmPath);

const finalWebm = path.join(outDir, 'agnt_teams-demo.webm');
fs.copyFileSync(webmPath, finalWebm);
fs.unlinkSync(webmPath);

const mp4Path = path.join(outDir, 'agnt_teams-demo.mp4');
console.log('Converting to MP4…');
execFileSync(ffmpeg, [
  '-y', '-i', finalWebm,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '19',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  '-r', '30',
  mp4Path,
], { stdio: 'inherit' });

const size = (fs.statSync(mp4Path).size / 1e6).toFixed(1);
console.log(`\nDone: ${mp4Path} (${size} MB)`);
