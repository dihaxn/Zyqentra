// Runs once when the console's server starts: begin the background pass (see lib/worker.mjs).
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.ZYQENTRA_WORKER === 'off') return;
  const [{ startWorker }, { callGateway }] = await Promise.all([import('./lib/worker.mjs'), import('./lib/gateway-client.mjs')]);
  const toJpeg = async (bytes) => {
    const { default: sharp } = await import('sharp');
    return sharp(bytes).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
  };
  startWorker({ callGateway, toJpeg });
}
