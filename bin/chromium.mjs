import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const STARTUP_TIMEOUT = 30_000;
const STOP_TIMEOUT = 2_000;
const LONG_REQUESTS = new Set(['Page.printToPDF', 'Page.setDocumentContent', 'Runtime.evaluate']);

function abortable(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}

async function poll(read, signal) {
  while (true) {
    signal.throwIfAborted();
    try {
      const result = await abortable(Promise.resolve().then(read), signal);
      if (result) return result;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    // Keep the original abort reason rather than the timer's generic AbortError.
    await pause(80, undefined, { signal }).catch((error) => { throw signal.reason ?? error; });
  }
}

function parseDebugPort(content) {
  const [line] = content.split(/\r?\n/);
  if (!line) return undefined;
  if (!/^\d{1,5}$/.test(line) || Number(line) < 1 || Number(line) > 65535) {
    throw new Error('Chromium returned an invalid debug port.');
  }
  return Number(line);
}

async function readPageTarget(port, signal) {
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal, redirect: 'error' });
  } catch (error) {
    if (['ECONNREFUSED', 'ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) return undefined;
    throw error;
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status >= 500) return undefined;
    throw new Error(`Chromium debug target discovery returned HTTP ${response.status}.`);
  }
  const targets = await response.json();
  if (!Array.isArray(targets)) throw new Error('Chromium returned an invalid debug target list.');
  const target = targets.find((entry) => entry?.type === 'page' && entry.url === 'about:blank');
  if (!target) return undefined;
  const url = URL.parse(target.webSocketDebuggerUrl);
  if (!url || url.origin !== `ws://127.0.0.1:${port}` || url.username || url.password || url.search || url.hash
      || !/^\/devtools\/page\/[^/]+$/.test(url.pathname)) {
    throw new Error('Chromium returned an invalid page debugger URL.');
  }
  return url;
}

async function stopChild(child, stopped) {
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    const done = await abortable(stopped, AbortSignal.timeout(STOP_TIMEOUT)).then(() => true, () => false);
    if (done) return;
    child.kill('SIGKILL');
  }
  try {
    await abortable(stopped, AbortSignal.timeout(STOP_TIMEOUT));
  } catch {
    child.unref();
    throw new Error('Timed out waiting for Chromium to terminate.');
  }
}

export async function withChromium(chrome, run, { signal: callerSignal } = {}) {
  callerSignal?.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), 'multiab-browser-'));
  const browser = new AbortController();
  const signal = callerSignal ? AbortSignal.any([callerSignal, browser.signal]) : browser.signal;
  const waiters = new Map();
  let child;
  let stopped;
  let socket;
  let socketOpen;
  let id = 0;
  let failed = false;
  const disconnect = (message, cause) => browser.abort(new Error(message, { cause }));
  const removeWaiter = (requestId) => {
    const waiter = waiters.get(requestId);
    if (waiter) {
      waiters.delete(requestId);
      clearTimeout(waiter.timer);
    }
    return waiter;
  };
  const abortRequests = () => {
    for (const requestId of waiters.keys()) removeWaiter(requestId).reject(signal.reason);
  };
  signal.addEventListener('abort', abortRequests, { once: true });

  function request(method, params = {}) {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Chromium debug WebSocket is not open.');
      const requestId = ++id;
      const timer = setTimeout(() => {
        removeWaiter(requestId)?.reject(new Error(`Chromium timed out on ${method}.`));
      }, LONG_REQUESTS.has(method) ? 120_000 : 15_000);
      waiters.set(requestId, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id: requestId, method, params }));
      } catch (error) {
        removeWaiter(requestId)?.reject(error);
      }
    });
  }

  async function evaluate(expression) {
    const result = await request('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }

  async function until(read, label, timeout = 12000) {
    const deadline = AbortSignal.timeout(timeout);
    try {
      return await poll(read, AbortSignal.any([signal, deadline]));
    } catch (error) {
      if (error === deadline.reason) throw new Error(`Timed out waiting for ${label}.`);
      throw error;
    }
  }

  try {
    signal.throwIfAborted();
    // A private user data directory avoids Chrome's profile lock and enables an ephemeral debug port.
    child = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', '--window-size=1480,940', `--user-data-dir=${directory}`, 'about:blank'], { stdio: 'ignore' });
    stopped = new Promise((resolve) => child.once('close', resolve));
    child.on('error', (error) => disconnect(`Chromium process error: ${error.message}`, error));
    child.once('exit', (code, status) => disconnect(`Chromium exited with ${status ? `signal ${status}` : `status ${code}`}.`));

    const deadline = AbortSignal.timeout(STARTUP_TIMEOUT);
    const startupSignal = AbortSignal.any([signal, deadline]);
    let stage = 'debug port';
    try {
      const port = await poll(async () => parseDebugPort(await readFile(join(directory, 'DevToolsActivePort'), { encoding: 'utf8', signal: startupSignal })), startupSignal);
      stage = 'page target';
      const url = await poll(() => readPageTarget(port, startupSignal), startupSignal);
      stage = 'debug WebSocket';
      socket = new WebSocket(url);
      socket.addEventListener('error', (error) => disconnect('Chromium debug WebSocket failed.', error));
      socket.addEventListener('close', () => disconnect('Chromium debug WebSocket closed.'));
      socket.addEventListener('message', ({ data }) => {
        let message;
        try { message = JSON.parse(data); } catch (error) {
          disconnect('Chromium returned an invalid debug message.', error);
          return;
        }
        const waiter = removeWaiter(message?.id);
        if (message?.error) waiter?.reject(new Error(message.error.message));
        else waiter?.resolve(message.result);
      });
      await abortable(new Promise((resolve) => {
        socketOpen = resolve;
        socket.addEventListener('open', socketOpen, { once: true });
      }), startupSignal);
    } catch (error) {
      if (startupSignal.reason === deadline.reason && deadline.aborted) throw new Error(`Timed out waiting for Chromium ${stage}.`);
      throw error;
    }
    signal.throwIfAborted();
    return await abortable(Promise.resolve().then(() => run({ request, evaluate, until, directory })), signal);
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    disconnect('Chromium session ended.');
    signal.removeEventListener('abort', abortRequests);
    if (socketOpen) socket.removeEventListener('open', socketOpen);
    socket?.close();
    try {
      if (child) await stopChild(child, stopped);
    } catch (error) {
      if (!failed) throw error;
    } finally {
      // Chromium helpers can still finish profile writes after the main process closes.
      await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }).catch((error) => {
        if (!failed) throw error;
      });
    }
  }
}
