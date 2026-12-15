'use strict';
// Small JSON files in DATA_DIR: what the bot remembers about clients and retries.
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const file = (name) => path.join(config.dataDir, name);

function read(name, def) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch {
    return def;
  }
}

function write(name, data) {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const tmp = `${file(name)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file(name));
  } catch (err) {
    console.warn(`[store] could not save ${name}:`, err.message);
  }
}

/** One client's record, by Telegram ID: { counterpartyId, phone, amoContactId, noPhoneLeads } */
const getClient = (tgId) => read('clients.json', {})[tgId] || {};

function updateClient(tgId, patch) {
  const all = read('clients.json', {});
  all[tgId] = { ...all[tgId], ...patch };
  write('clients.json', all);
  return all[tgId];
}

/**
 * A retry queue in DATA_DIR/<name>. `push` adds a job; `run(fn)` calls fn(job) for each,
 * keeps the ones that throw (up to maxAttempts) and never loses a job pushed meanwhile.
 */
function queue(name, maxAttempts = 30) {
  let running = false;
  return {
    push(job) {
      const jobs = read(name, []);
      jobs.push({ key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, attempts: 0, ...job });
      write(name, jobs);
    },
    size: () => read(name, []).length,
    async run(fn) {
      if (running) return;
      running = true;
      try {
        const jobs = read(name, []);
        if (!jobs.length) return;
        const failed = new Map();
        for (const job of jobs) {
          try {
            await fn(job);
          } catch (err) {
            job.attempts += 1;
            if (job.attempts >= maxAttempts) console.error(`[retry] ${name}: gave up on ${job.key}:`, err.message);
            else failed.set(job.key, job);
          }
        }
        const tried = new Set(jobs.map((j) => j.key));
        const now = read(name, []);
        write(name, now.filter((j) => !tried.has(j.key) || failed.has(j.key)).map((j) => failed.get(j.key) || j));
      } finally {
        running = false;
      }
    },
  };
}

module.exports = { read, write, getClient, updateClient, queue };
