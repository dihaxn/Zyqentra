// The console's one connection to the Gateway. No Next.js imports, so the background worker
// (instrumentation) can use it as well as the pages, through gateway.mjs.
import { GatewayClient } from '@openclaw/gateway-client';
import { PROTOCOL_VERSION } from '@openclaw/gateway-protocol/version';
import { assertAllowedMethod } from './gateway-methods.mjs';

const CONNECT_TIMEOUT_MS = 10_000;

/**
 * One Gateway connection per server process, reused across requests. The token
 * stays on the server: browsers only ever talk to this app.
 */
function connect() {
  const url = process.env.OPENCLAW_GATEWAY_URL ?? 'ws://127.0.0.1:18789';
  const token = process.env.OPENCLAW_GATEWAY_TOKEN;
  if (!token) throw new Error('OPENCLAW_GATEWAY_TOKEN is not set for the console.');

  let readyResolve;
  let readyReject;
  const ready = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  const client = new GatewayClient({
    url,
    token,
    minProtocol: PROTOCOL_VERSION,
    maxProtocol: PROTOCOL_VERSION,
    onHelloOk: () => readyResolve(),
    onConnectError: (error) => readyReject(error),
  });
  client.start();
  const timer = setTimeout(() => readyReject(new Error(`Gateway at ${url} did not answer.`)), CONNECT_TIMEOUT_MS);
  ready.finally(() => clearTimeout(timer)).catch(() => undefined);
  return { client, ready };
}

function connection() {
  const cache = globalThis;
  if (!cache.__zyqentraGateway) {
    cache.__zyqentraGateway = connect();
    cache.__zyqentraGateway.ready.catch(() => {
      // Let the next request try a fresh connection.
      cache.__zyqentraGateway?.client.stop();
      cache.__zyqentraGateway = undefined;
    });
  }
  return cache.__zyqentraGateway;
}

export async function callGateway(method, params = {}) {
  assertAllowedMethod(method);
  const { client, ready } = connection();
  await ready;
  return client.request(method, params);
}
