#!/usr/bin/env node
/**
 * Desapega Hybrid — Native Messaging Host (Chrome / Edge / Firefox WebExtension).
 *
 * Implementa o protocolo padrão WebExtensions Native Messaging sobre stdio:
 * cada mensagem é precedida por um inteiro uint32 little-endian de 4 bytes
 * indicando o tamanho em bytes do payload JSON UTF-8 (limite de 1 MiB).
 */
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_MESSAGE_BYTES = 1024 * 1024;
const LOCAL_HOST = '127.0.0.1';
const LOCAL_PORT = Number(process.env.DESAPEGA_PORT || 4177);
const BRIDGE_TOKEN = String(process.env.DESAPEGA_EXTENSION_TOKEN || '');

export function encodeNativeMessage(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  if (body.length > MAX_MESSAGE_BYTES) {
    throw new Error(`Mensagem Native Messaging excede limite de ${MAX_MESSAGE_BYTES} bytes.`);
  }
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

export function createNativeMessageDecoder(onMessage, onError = () => {}) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const expectedLength = buffer.readUInt32LE(0);
      if (expectedLength === 0 || expectedLength > MAX_MESSAGE_BYTES) {
        onError(new Error(`Tamanho inválido de frame Native Messaging: ${expectedLength}`));
        buffer = Buffer.alloc(0);
        return;
      }
      if (buffer.length < 4 + expectedLength) return;
      const rawJson = buffer.subarray(4, 4 + expectedLength).toString('utf8');
      buffer = buffer.subarray(4 + expectedLength);
      try {
        onMessage(JSON.parse(rawJson));
      } catch (err) {
        onError(err);
      }
    }
  };
}

function postToLocalServer(endpoint, body) {
  return new Promise((resolve) => {
    const serialized = Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request(
      {
        hostname: LOCAL_HOST,
        port: LOCAL_PORT,
        path: endpoint,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': serialized.length,
          ...(BRIDGE_TOKEN ? { 'x-desapega-extension-token': BRIDGE_TOKEN } : {}),
        },
        timeout: 4000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, body: parsed });
          } catch {
            resolve({ ok: false, status: res.statusCode, body: null });
          }
        });
      },
    );
    req.on('error', (err) => resolve({ ok: false, error: String(err.message) }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'local_server_timeout' });
    });
    req.write(serialized);
    req.end();
  });
}

export async function handleNativeEnvelope(message, { relay = postToLocalServer } = {}) {
  if (!message || typeof message !== 'object') {
    return { ok: false, error: 'invalid_envelope' };
  }
  const type = String(message.type || '');
  if (type === 'ping') {
    return {
      ok: true,
      type: 'pong',
      host: 'br.com.desapega.companion',
      protocolVersion: 1,
      serverPort: LOCAL_PORT,
      timestamp: new Date().toISOString(),
    };
  }
  if (type === 'heartbeat') {
    const res = await relay('/api/extension/heartbeat', { ...message, transport: 'native_messaging' });
    return { ok: res.ok, type: 'heartbeat_ack', server: res.body ?? null, error: res.error ?? null };
  }
  if (type === 'page_event' || type === 'command_result' || type === 'observation') {
    const res = await relay('/api/extension/event', { ...message, transport: 'native_messaging' });
    return { ok: res.ok, type: 'event_ack', server: res.body ?? null, error: res.error ?? null };
  }
  return { ok: false, error: `unsupported_message_type:${type}` };
}

function runStdioHost() {
  const write = (obj) => {
    try {
      process.stdout.write(encodeNativeMessage(obj));
    } catch {
      // Ignore broken pipe when browser closes the native port.
    }
  };

  const decode = createNativeMessageDecoder(
    async (msg) => {
      const reply = await handleNativeEnvelope(msg);
      write(reply);
    },
    (err) => {
      write({ ok: false, error: String(err?.message || err) });
    },
  );

  process.stdin.on('data', decode);
  process.stdin.on('end', () => process.exit(0));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runStdioHost();
}
