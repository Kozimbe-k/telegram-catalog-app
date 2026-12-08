'use strict';
// Runs the bot on your own computer: opens a free Cloudflare quick tunnel
// (a temporary public https address pointing at this computer), puts that
// address into WEBAPP_URL and starts the server. Run: npm run local
const path = require('node:path');
const { spawn } = require('node:child_process');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  /* no .env: demo products, and the bot stays off without BOT_TOKEN */
}

const port = process.env.PORT || '3000';
const bin = process.env.CLOUDFLARED_BIN || 'cloudflared';
const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

console.log('Opening a Cloudflare tunnel…');
const tunnel = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], {
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

let started = false;
const timer = setTimeout(() => {
  if (!started) {
    console.error('\nThe tunnel did not give an address within 60 s. Check the internet connection and run again.');
    process.exit(1);
  }
}, 60000);

function onOutput(chunk) {
  if (started) return;
  const m = String(chunk).match(URL_RE);
  if (!m) return;
  started = true;
  clearTimeout(timer);
  process.env.WEBAPP_URL = m[0];
  console.log(`\nMini-app address: ${m[0]}`);
  console.log('Keep this window open. Closing it stops the bot.\n');
  require('../src/server');
}
tunnel.stdout.on('data', onOutput);
tunnel.stderr.on('data', onOutput);

tunnel.on('error', (err) => {
  if (err.code === 'ENOENT') {
    console.error(
      '\ncloudflared is not installed. Install it once, then open a NEW terminal window and run "npm run local" again:\n' +
        '  Windows:  winget install --id Cloudflare.cloudflared\n' +
        '  macOS:    brew install cloudflared\n' +
        '  Other:    https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/\n'
    );
  } else {
    console.error('Could not start cloudflared:', err.message);
  }
  process.exit(1);
});

tunnel.on('exit', (code) => {
  console.error(`\nThe tunnel closed (code ${code}). The mini-app is no longer reachable; run "npm run local" again.`);
  process.exit(1);
});

const stop = () => {
  tunnel.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
