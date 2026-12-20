"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getWaStatus = getWaStatus;
exports.connectWhatsApp = connectWhatsApp;
exports.disconnectWhatsApp = disconnectWhatsApp;
exports.sendWhatsAppMessage = sendWhatsAppMessage;
const baileys_1 = require("@whiskeysockets/baileys");
const qrcode_1 = __importDefault(require("qrcode"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const SESSION_DIR = path_1.default.resolve(process.cwd(), 'whatsapp-session');
let sock = null;
let status = { connected: false, qr: null, qrRaw: null, phoneNumber: null, lastError: null };
let connecting = false;
let reconnectTimer = null;
function getWaStatus() { return { ...status }; }
function clearReconnect() {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
}
function resetStatus() {
    status = { connected: false, qr: null, qrRaw: null, phoneNumber: null, lastError: null };
}
async function connectWhatsApp(opts = {}) {
    if (connecting)
        return status;
    connecting = true;
    clearReconnect();
    status.lastError = null;
    try {
        if (!fs_1.default.existsSync(SESSION_DIR))
            fs_1.default.mkdirSync(SESSION_DIR, { recursive: true });
        // Close any previous socket so "Regenerate QR Code" always produces a fresh QR.
        if (sock) {
            const old = sock;
            sock = null;
            try {
                old.ev.removeAllListeners('connection.update');
            }
            catch { }
            try {
                old.end(new Error('restart'));
            }
            catch { }
            await new Promise((r) => setTimeout(r, 400));
        }
        if (opts.fresh) {
            try {
                fs_1.default.rmSync(SESSION_DIR, { recursive: true, force: true });
            }
            catch { }
            if (!fs_1.default.existsSync(SESSION_DIR))
                fs_1.default.mkdirSync(SESSION_DIR, { recursive: true });
        }
        const { state, saveCreds } = await (0, baileys_1.useMultiFileAuthState)(SESSION_DIR);
        // Fall back to the bundled Baileys version if the version lookup fails (offline/no DNS).
        let version;
        try {
            version = (await (0, baileys_1.fetchLatestBaileysVersion)()).version;
        }
        catch {
            version = undefined;
        }
        const current = (0, baileys_1.makeWASocket)({
            ...(version ? { version } : {}),
            auth: state,
            printQRInTerminal: false,
            browser: baileys_1.Browsers.ubuntu('Chrome'),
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
            if (sock !== current)
                return;
            const { connection, lastDisconnect, qr } = update;
            if (qr) {
                status.qrRaw = qr;
                try {
                    status.qr = await qrcode_1.default.toDataURL(qr, { margin: 1, width: 280 });
                }
                catch {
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
                const code = lastDisconnect?.error?.output?.statusCode;
                if (code === baileys_1.DisconnectReason.loggedOut) {
                    status.lastError = 'Logged out. Click Generate QR Code to link again.';
                    status.qr = null;
                    status.qrRaw = null;
                    sock = null;
                    try {
                        fs_1.default.rmSync(SESSION_DIR, { recursive: true, force: true });
                    }
                    catch { }
                }
                else {
                    // Reconnect automatically unless another connect is already in flight.
                    clearReconnect();
                    reconnectTimer = setTimeout(() => {
                        reconnectTimer = null;
                        if (!connecting)
                            connectWhatsApp().catch(() => { });
                    }, 2000);
                }
            }
        });
    }
    catch (e) {
        status.lastError = e?.message || 'Connection failed';
    }
    finally {
        connecting = false;
    }
    return status;
}
async function disconnectWhatsApp() {
    clearReconnect();
    try {
        await sock?.logout();
    }
    catch { }
    try {
        sock?.end(new Error('disconnect'));
    }
    catch { }
    sock = null;
    resetStatus();
    try {
        fs_1.default.rmSync(SESSION_DIR, { recursive: true, force: true });
    }
    catch { }
}
async function sendWhatsAppMessage(to, text) {
    if (!sock || !status.connected)
        return false;
    try {
        // Baileys expects JID like 919xxxxxxxxx@s.whatsapp.net
        const digits = to.replace(/\D/g, '');
        if (!digits)
            return false;
        const jid = `${digits}@s.whatsapp.net`;
        await sock.sendMessage(jid, { text });
        return true;
    }
    catch (e) {
        console.error('WA send failed', e);
        return false;
    }
}
