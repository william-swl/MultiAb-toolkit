import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

export async function withChromium(chrome, run) {
  const directory = await mkdtemp(join(tmpdir(), 'multiab-browser-'));
  const child = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--remote-debugging-port=0', '--window-size=1480,940', `--user-data-dir=${directory}`, 'about:blank'], { stdio: 'ignore' });
  let startupError;
  child.on('error', (error) => { startupError = error; });
  const stopped = new Promise((resolve) => child.once('close', resolve));
  let socket;

  async function until(read, label, timeout = 12000) {
    const expiry = Date.now() + timeout;
    do {
      try { const result = await read(); if (result) return result; } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      await pause(80);
    } while (Date.now() < expiry);
    throw new Error(`Timed out waiting for ${label}`);
  }

  try {
    const portFile = await until(() => {
      if (startupError) throw startupError;
      if (child.exitCode !== null) throw new Error(`Chromium exited with status ${child.exitCode}.`);
      return readFile(join(directory, 'DevToolsActivePort'), 'utf8');
    }, 'Chromium debug port', 30000);
    const [port] = portFile.trim().split('\n');
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
    const target = targets.find(({ type }) => type === 'page');
    assert(target);
    socket = new WebSocket(target.webSocketDebuggerUrl);
    const waiters = new Map();
    let id = 0;
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      const waiter = waiters.get(message.id);
      if (!waiter) return;
      waiters.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    });
    function request(method, params = {}) {
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const timer = setTimeout(() => {
          waiters.delete(requestId);
          reject(new Error(`Chromium timed out on ${method}.`));
        }, method === 'Page.printToPDF' ? 120000 : 15000);
        waiters.set(requestId, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    }
    async function evaluate(expression) {
      const result = await request('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    }
    await run({ request, evaluate, until, directory });
  } finally {
    socket?.close();
    child.kill();
    await stopped;
    // Chromium helpers can still finish profile writes after the main process closes.
    await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}
