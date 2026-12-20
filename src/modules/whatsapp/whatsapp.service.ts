import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, WASocket, Browsers } from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import path from 'path';
import fs from 'fs';
import { Boom } from '@hapi/boom';

const SESSION_DIR = path.resolve(process.cwd(), 'whatsapp-session');

export interface WaStatus {
  connected: boolean;
  qr: string | null; // data URL
  qrRaw: string | null;
  phoneNumber: string | null;
  lastError: string | null;
}

let sock: WASocket | null = null;
let status: WaStatus = { connected: false, qr: null, qrRaw: null, phoneNumber: null, lastError: null };
let connecting = false;
let reconnectTimer: NodeJS.Timeout | null = null;

export function getWaStatus(): WaStatus { return { ...status }; }

function clearReconnect() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function resetStatus() {
  status = { connected: false, qr: null, qrRaw: null, phoneNumber: null, lastError: null };
}

export async function connectWhatsApp(opts: { fresh?: boolean } = {}): Promise<WaStatus> {
  if (connecting) return status;
  connecting = true;
  clearReconnect();
  status.lastError = null;
  try {
    if (!fs.existsSync(SESSION_DIR)) fs.mkdirSync(SESSION_DIR, { recursive: true });

    // Close any previous socket so "Regenerate QR Code" always produces a fresh QR.
    if (sock) {
      const old = sock;
      sock = null;
      try { old.ev.removeAllListeners('connection.update'); } catch {}
      try { old.end(new Error('restart')); } catch {}
      await new Promise((r) => setTimeout(r, 400));
    }
    if (opts.fresh) {
      try { fs.rmSync(SESSION_DIR, { recursive: true, force: true }); } catch {}
      if (!fs.existsSync(SESSION_DIR)) fs.mkdirSync(SESSION_DIR, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

    // Fall back to the bundled Baileys version if the version lookup fails (offline/no DNS).
    let version: [number, number, number] | undefined;
    try {
      version = (await fetchLatestBaileysVersion()).version;
    } catch {
      version = undefined;
    }

    const current = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      printQRInTerminal: false,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      connectTimeoutMs: 30000,
      defaultQueryTimeoutMs: 30000,
      keepAliveIntervalMs: 25000,
    });
    sock = current;

    current.ev.on('creds.update', saveCreds);
    current.ev.on('connection.update', async (update) => {
      // Ignore events from a socket that has been replaced.
      if (sock !== current) return;
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        status.qrRaw = qr;
        try {
          status.qr = await QRCode.toDataURL(qr, { margin: 1, width: 280 });
        } catch {
          status.qr = null;
          status.lastError = 'QR image generation failed';
        }
      }
      if (connection === 'open') {
        status.connected = true;
        status.qr = null;
        status.qrRaw = null;
        const id = current.user?.id || '';
        status.phoneNumber = id.split(':')[0] || id.split('@')[0] || null;
      }
      if (connection === 'close') {
        status.connected = false;
        const code = (lastDisconnect?.error as Boom)?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          status.lastError = 'Logged out. Click Generate QR Code to link again.';
          status.qr = null;
          status.qrRaw = null;
          sock = null;
          try { fs.rmSync(SESSION_DIR, { recursive: true, force: true }); } catch {}
        } else {
          // Reconnect automatically unless another connect is already in flight.
          clearReconnect();
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (!connecting) connectWhatsApp().catch(() => {});
          }, 2000);
        }
      }
    });
  } catch (e: any) {
    status.lastError = e?.message || 'Connection failed';
  } finally {
    connecting = false;
  }
  return status;
}

export async function disconnectWhatsApp(): Promise<void> {
  clearReconnect();
  try { await sock?.logout(); } catch {}
  try { sock?.end(new Error('disconnect')); } catch {}
  sock = null;
  resetStatus();
  try { fs.rmSync(SESSION_DIR, { recursive: true, force: true }); } catch {}
}

export async function sendWhatsAppMessage(to: string, text: string): Promise<boolean> {
  if (!sock || !status.connected) return false;
  try {
    // Baileys expects JID like 919xxxxxxxxx@s.whatsapp.net
    const digits = to.replace(/\D/g, '');
    if (!digits) return false;
    const jid = `${digits}@s.whatsapp.net`;
    await sock.sendMessage(jid, { text });
    return true;
  } catch (e) {
    console.error('WA send failed', e);
    return false;
  }
}
