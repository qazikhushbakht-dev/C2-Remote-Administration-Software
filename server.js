const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const WebSocket = require('ws');

const FRONTEND_PATH = path.join(__dirname, 'frontend.html');
const SHARE_DIR = path.join(__dirname, 'SharedFiles');
const PORT = 3000;
const HOST = '127.0.0.1';
const HEARTBEAT_INTERVAL = 25000;

fs.mkdirSync(SHARE_DIR, { recursive: true });

// 1. Configure Multer (memoryStorage so destDir/targetPath can be inspected cleanly)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB cap
});

function cleanFileName(name) {
    const base = path.basename(String(name || 'upload.bin')).replace(/[<>:"|?*]/g, '_');
    return base || 'upload.bin';
}

function buildDestinationPath(req) {
    const rawTargetPath = String(req.query.targetPath || req.body.targetPath || '').trim();
    const rawDestDir = String(req.query.destDir || req.body.destDir || '').trim();
    const rawFileName = String(req.query.fileName || req.body.fileName || '').trim();
    const overwrite = String(req.query.overwrite || req.body.overwrite || '').toLowerCase() === 'true';

    const fallbackName = cleanFileName(req.file.originalname);
    const chosenName = rawFileName ? cleanFileName(rawFileName) : fallbackName;
    const finalName = overwrite
        ? chosenName
        : `${Date.now()}-${crypto.randomBytes(2).toString('hex')}-${chosenName}`;

    // Explicit targetPath (either a directory or an exact file path)
    if (rawTargetPath) {
        const resolved = path.resolve(rawTargetPath);
        const endsWithSep = rawTargetPath.endsWith('/') || rawTargetPath.endsWith('\\');
        const isExistingDir = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory();

        if (endsWithSep || isExistingDir) {
            return { dir: resolved, filePath: path.join(resolved, finalName) };
        }
        return { dir: path.dirname(resolved), filePath: resolved };
    }

    // Explicit destDir (any folder path on the server, defaulting to __dirname)
    const dir = rawDestDir ? path.resolve(rawDestDir) : __dirname;
    return { dir, filePath: path.join(dir, finalName) };
}

// 2. Express HTTP App (frontend UI + custom upload + optional shared downloads)
const app = express();

// agentId -> { ws, id, hostname, os, connectedAt }
const agents = new Map();
// Active dashboard UI sockets
const uiClients = new Set();

function getAgentsList() {
    return Array.from(agents.values()).map((entry) => ({
        agentId: entry.id,
        hostname: entry.hostname,
        os: entry.os,
        connectedAt: entry.connectedAt,
    }));
}

function sendToClient(clientWs, payloadObj) {
    if (clientWs && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payloadObj));
    }
}

function broadcastToClients(payloadObj) {
    const raw = JSON.stringify(payloadObj);
    for (const clientWs of uiClients) {
        if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(raw);
        }
    }
}

function registerAgent(ws, desiredId, meta = {}) {
    let agentId = String(desiredId || '').trim();
    if (!agentId) {
        agentId = `agent-${crypto.randomBytes(3).toString('hex')}`;
    }

    const existing = agents.get(agentId);
    if (existing && existing.ws !== ws) {
        console.log(`[-] Replacing existing socket for agent '${agentId}'...`);
        existing.ws.terminate();
    }

    const record = {
        ws,
        id: agentId,
        hostname: meta.hostname || 'unknown-host',
        os: meta.os || 'unknown-os',
        connectedAt: new Date().toISOString(),
    };

    agents.set(agentId, record);
    ws.boundAgentId = agentId;

    console.log(`[+] Agent connected: ${agentId} (${record.hostname} | ${record.os}) | Total: ${agents.size}`);
    broadcastToClients({ type: 'agents_list', agents: getAgentsList() });
}

// Serve frontend.html
app.get('/', (req, res) => {
    fs.readFile(FRONTEND_PATH, 'utf8', (err, html) => {
        if (err) {
            console.error('[!] Failed to read frontend.html:', err.message);
            res.status(500).type('text/plain').send('500 Internal Server Error: Unable to load frontend.html');
            return;
        }
        res.status(200).type('text/html').send(html);
    });
});

// Upload file to chosen destDir or targetPath
app.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ ok: false, error: 'Missing file field "file".' });
    }

    const { dir, filePath } = buildDestinationPath(req);
    fs.mkdirSync(dir, { recursive: true });

    fs.writeFile(filePath, req.file.buffer, (err) => {
        if (err) {
            console.error('[!] Failed to write uploaded file:', err.message);
            return res.status(500).json({ ok: false, error: err.message });
        }

        const agentId = String(req.body.agentId || req.query.agentId || 'unknown-agent');
        const info = {
            agentId,
            originalName: req.file.originalname,
            savedPath: filePath,
            size: req.file.size,
        };

        broadcastToClients({
            type: 'file_received',
            agentId,
            file: info,
            timestamp: new Date().toISOString(),
        });

        return res.status(201).json({ ok: true, file: info });
    });
});

// Download a file placed inside SharedFiles
app.get('/files/:name', (req, res) => {
    const safeName = cleanFileName(req.params.name);
    const fullPath = path.join(SHARE_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
        return res.status(404).send('File not found');
    }
    return res.download(fullPath, safeName);
});

// Express / Multer error middleware
app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        return res.status(400).json({ ok: false, error: `Upload error: ${err.code}` });
    }
    if (err) {
        console.error('[!] HTTP server error:', err.message);
        return res.status(500).json({ ok: false, error: 'Internal server error' });
    }
    return next();
});

// 3. Create HTTP Server & Attach WebSocket Server on the Same Port
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

wss.on('connection', (ws, req) => {
    const rawUrl = req.url || '/';
    const queryString = rawUrl.includes('?') ? rawUrl.split('?')[1] : '';
    const urlParams = new URLSearchParams(queryString);
    const role = urlParams.get('role');
    const queryAgentId = urlParams.get('agentId');

    ws.isAlive = true;
    ws.role = role;
    ws.boundAgentId = null;

    ws.on('pong', () => {
        ws.isAlive = true;
    });

    if (role === 'agent') {
        registerAgent(ws, queryAgentId, {
            hostname: urlParams.get('hostname') || undefined,
            os: urlParams.get('os') || undefined,
        });

        ws.on('message', (message) => {
            const rawText = message.toString();
            const agentId = ws.boundAgentId;
            if (!agentId) return;

            let parsed = null;
            try {
                parsed = JSON.parse(rawText);
            } catch {
                parsed = null;
            }

            if (parsed && parsed.type === 'register') {
                if (parsed.agentId && parsed.agentId !== agentId) {
                    agents.delete(agentId);
                }
                registerAgent(ws, parsed.agentId || agentId, parsed.meta || {});
                return;
            }

            broadcastToClients({
                type: 'agent_output',
                agentId,
                data: parsed && parsed.data !== undefined ? parsed.data : rawText,
                timestamp: new Date().toISOString(),
            });
        });

        ws.on('close', () => {
            const agentId = ws.boundAgentId;
            if (agentId && agents.get(agentId)?.ws === ws) {
                agents.delete(agentId);
                console.log(`[-] Agent disconnected: ${agentId} | Remaining: ${agents.size}`);
                broadcastToClients({ type: 'agents_list', agents: getAgentsList() });
            }
        });

        ws.on('error', (err) => {
            console.error(`[!] Agent socket error (${ws.boundAgentId || 'unregistered'}):`, err.message);
        });

    } else if (role === 'client') {
        uiClients.add(ws);
        console.log(`[+] Dashboard client connected | Active UIs: ${uiClients.size}`);
        sendToClient(ws, { type: 'agents_list', agents: getAgentsList() });

        ws.on('message', (message) => {
            const rawText = message.toString();
            let targetId = 'all';
            let commandPayload = rawText;

            try {
                const parsed = JSON.parse(rawText);
                if (parsed && parsed.type === 'get_agents') {
                    sendToClient(ws, { type: 'agents_list', agents: getAgentsList() });
                    return;
                }
                if (parsed && parsed.type === 'command') {
                    targetId = parsed.targetId || 'all';
                    commandPayload = parsed.payload !== undefined ? parsed.payload : '';
                }
            } catch {
                targetId = 'all';
                commandPayload = rawText;
            }

            const targets = targetId === 'all'
                ? Array.from(agents.values())
                : [agents.get(targetId)].filter(Boolean);

            if (targets.length === 0) {
                sendToClient(ws, {
                    type: 'error',
                    message: targetId === 'all'
                        ? 'No target agents are currently connected.'
                        : `Target agent '${targetId}' is not connected.`,
                });
                return;
            }

            console.log(`[->] Dispatching to '${targetId}' (${targets.length} agent(s)): ${String(commandPayload).slice(0, 120)}`);

            for (const entry of targets) {
                if (entry.ws.readyState === WebSocket.OPEN) {
                    entry.ws.send(JSON.stringify({
                        type: 'command',
                        targetId: entry.id,
                        payload: commandPayload,
                    }));
                }
            }
        });

        ws.on('close', () => {
            uiClients.delete(ws);
            console.log(`[-] Dashboard client disconnected | Active UIs: ${uiClients.size}`);
        });

        ws.on('error', (err) => {
            console.error('[!] Dashboard client socket error:', err.message);
        });

    } else {
        ws.close(1008, 'Invalid role parameter');
    }
});

// 4. Heartbeat interval to prune dead connections
const interval = setInterval(() => {
    wss.clients.forEach((ws) => {
        if (ws.isAlive === false) {
            return ws.terminate();
        }
        ws.isAlive = false;
        ws.ping();
    });
}, HEARTBEAT_INTERVAL);

wss.on('close', () => {
    clearInterval(interval);
});

server.listen(PORT, HOST, () => {
    console.log(`[*] Multi-Agent Server + Upload Relay running at http://${HOST}:${PORT}`);
});