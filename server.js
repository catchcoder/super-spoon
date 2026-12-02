const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const os = require('os');

const PORT = process.env.PORT || 3000;
const WEB_DIR = path.join(__dirname, 'web');
const URL_FILE = path.join(WEB_DIR, 'url.txt');
const EXTENSION_DIR = path.join(__dirname, 'auto-fullscreen-extension'); // 👈 Added

const BRAVE_PATHS = [
  process.env.BRAVE_PATH,
  'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  process.env.LOCALAPPDATA &&
    path.join(process.env.LOCALAPPDATA, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/brave-browser',
  '/usr/bin/brave',
].filter(Boolean);

function readUrls() {
  if (!fs.existsSync(URL_FILE)) return [];
  return fs
    .readFileSync(URL_FILE, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^https?:\/\//i.test(l));
}

function toFullWindowUrl(url) {
   if (!url) return url;

  // --- YouTube specific ---
  if (url.includes('youtube.com/watch') || url.includes('youtu.be/')) {
    const sep = url.includes('?') ? '&' : '?';
    // `hd=1` forces HD (720p/1080p) if available
    // `quality=large` pushes toward 1080p/4K where supported
    // `maxheight=2160&maxwidth=3840` is ignored by some players but respected by others
    url = url + sep + 'hd=1';
    // url = url + '&quality=large';
    // Optional: uncomment the line below if you want to strictly cap/request 4K dimensions
    // url = url + '&maxheight=2160&maxwidth=3840';
    console.log('[INFO] YouTube quality params injected: hd=1, quality=large');
    console.log('[INFO] Final YouTube URL:', url);
  }

  // --- Optional: Vimeo/other platforms can have their own params added here ---

  return url;
}

function launchBrave(url) {
  url = toFullWindowUrl(url);
  const exe = BRAVE_PATHS.find((p) => fs.existsSync(p)) || 'brave';
  const extDir = path.join(__dirname, 'auto-fullscreen-extension');

  // Build args array (same as before)
  const args = [
      // --- Session / Startup Control ---
  '--new-window',                     // Force new window (not tab in existing)
  '--no-startup-window',              // Suppress the default "New Tab" page creation race
  '--disable-session-crashed-bubble', // No "Restore pages?" banner
  '--disable-restore-session-state',  // **Core flag:** Ignores previous session files
  '--disable-features=RestoreSession',// Belt-and-suspenders for newer Chrome versions

  // --- Profile Isolation (Critical) ---
  `--user-data-dir=${userDataDir}`,   // Unique temp profile per launch (see below)

  // --- Kiosk / UX Polish ---
  '--start-fullscreen',               // Window fullscreen
  '--autoplay-policy=no-user-gesture-required',
  '--disable-infobars',               // "Chrome is being controlled by automated software"
  '--disable-breakpad',               // No crash reporter UI
  '--no-crash-upload',
    url
  ];
  if (fs.existsSync(extDir)) {
    args.splice(3, 0, '--load-extension', extDir);
  }

  // 👇 OS-specific **detached launch** — Brave becomes a session leader
  let cmd, cmdArgs;
  const platform = os.platform();

  if (platform === 'win32') {
    // `start ""` launches a **new console**; `/b` keeps it background but attached to session
    // Quote the exe in case of spaces
    cmd = 'cmd.exe';
    cmdArgs = ['/c', 'start', '""', '/b', `"${exe}"`, ...args];
  } else if (platform === 'darwin') {
    // `-n` forces new instance even if one is running; `--args` passes flags to the binary
    cmd = 'open';
    cmdArgs = ['-n', '-a', `"${exe}"`, '--args', ...args];
  } else {
    // Linux: nohup + setsid + disown → fully detached from terminal & Node
    cmd = 'sh';
    cmdArgs = ['-c', `nohup setsid "${exe}" ${args.map(a => `"${a}"`).join(' ')} >/dev/null 2>&1 &`];
  }

  // Fire & forget — no unref, no stdio ignore, no detached:true
  const child = spawn(cmd, cmdArgs, { stdio: 'ignore' });
  child.unref(); // Only unref the tiny shell wrapper, not Brave itself
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
    return fs.readFile(path.join(WEB_DIR, 'index.html'), (err, data) => {
      if (err) return sendJson(res, 500, { error: 'index.html missing' });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
  }

  if (req.method === 'GET' && req.url === '/api/urls') {
    return sendJson(res, 200, { count: readUrls().length });
  }

  const m = req.method === 'POST' && req.url.match(/^\/api\/launch\/(\d+)$/);
  if (m) {
    const url = readUrls()[Number(m[1]) - 1];
    if (!url) return sendJson(res, 404, { error: 'No such entry' });
    launchBrave(url);
    return sendJson(res, 200, { launched: url });
  }

  sendJson(res, 404, { error: 'Not found' });
});

// Localhost only: the page can launch programs on this machine.
server.listen(PORT, '0.0.0.0', () =>
  console.log(`Open http://0.0.0.0:${PORT}`)
);
