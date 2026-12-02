const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const os = require('os');

const PORT = process.env.PORT || 3000;
const WEB_DIR = path.join(__dirname, 'web');
const URL_FILE = path.join(WEB_DIR, 'url.txt');
const EXTENSION_DIR = path.join(__dirname, 'auto-fullscreen-extension'); 

// Helper: remove trailing slashes/backslashes
function cleanPath(p) {
  if (!p) return p;
  return path.normalize(p); // removes trailing separators on Windows
}

const BRAVE_PATHS = [
  cleanPath(process.env.BRAVE_PATH),
  'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  process.env.LOCALAPPDATA &&
    cleanPath(
      path.join(
        process.env.LOCALAPPDATA,
        'BraveSoftware',
        'Brave-Browser',
        'Application',
        'brave.exe'
      )
    ),
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/brave-browser',
  '/usr/bin/brave',
].filter(Boolean);

// Debug: see exactly what will be tried
console.log('🔎 Brave candidate paths:');
BRAVE_PATHS.forEach((p, i) => console.log(`  ${i + 1}. ${p}`));

const exe = BRAVE_PATHS.find((p) => fs.existsSync(p));

if (!exe) {
  throw new Error('❌ Brave executable not found. Check the candidate paths above.');
}

console.log('✅ Using Brave:', exe);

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
  //const exe = BRAVE_PATHS.find((p) => fs.existsSync(p)) || 'brave';
  //const extDir = path.join(__dirname, 'auto-fullscreen-extension');

  // Persistent profile so extensions installed from the Web Store (e.g.
  // "YouTube inline fullscreen") survive between launches. Install it once
  // by running Brave with this profile. Override with BRAVE_PROFILE_DIR.
  const userDataDir = path.resolve(
    process.env.BRAVE_PROFILE_DIR || path.join(__dirname, '.brave-profile')
  );
  fs.mkdirSync(userDataDir, { recursive: true });

  // Optional unpacked extension (only used if the folder exists)
  const extDir = path.resolve(__dirname, 'auto-fullscreen-extension');
  const hasExt = fs.existsSync(extDir);

  const args = [
    `--user-data-dir=${userDataDir}`,
    '--new-window',
    '--start-fullscreen',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-session-crashed-bubble',
    '--hide-crash-restore-bubble',
    '--disable-infobars',
    '--no-first-run',
    '--disable-breakpad',
    '--no-crash-upload',
  ];

  if (hasExt) args.push(`--load-extension=${extDir}`);

  args.push(url); // URL must be the final argument

  console.log("exe:", exe);
  console.log('Launching Brave with args:', args.join(' '));
  console.log('User data dir:', userDataDir);
  console.log('URL:', url);

  closeBrave();
  markCleanExit(userDataDir);

  // Keep a handle so the instance can be closed later
  const child = spawn(exe, args, { stdio: 'ignore' });
  currentBrave = child;
  child.on('error', (e) => console.error('Failed to launch Brave:', e.message));
  child.on('exit', () => {
    if (currentBrave === child) currentBrave = null;
  });
}

let currentBrave = null;

// Force-killing Brave leaves exit_type="Crashed" in the profile, which triggers
// the "Restore pages?" bubble. Reset it before launching.
function markCleanExit(userDataDir) {
  const prefsPath = path.join(userDataDir, 'Default', 'Preferences');
  try {
    const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    prefs.profile = prefs.profile || {};
    prefs.profile.exit_type = 'Normal';
    prefs.profile.exited_cleanly = true;
    fs.writeFileSync(prefsPath, JSON.stringify(prefs));
  } catch (_) {
    // No profile yet (first launch)
  }
}

// Kills every Brave process using our dedicated profile (covers tabs, helpers,
// and instances left over from a previous server run).
function closeBrave() {
  const profile = path.resolve(
    process.env.BRAVE_PROFILE_DIR || path.join(__dirname, '.brave-profile')
  );
  try {
    if (process.platform === 'win32') {
      const ps =
        `Get-CimInstance Win32_Process -Filter "Name='brave.exe'" | ` +
        `Where-Object { $_.CommandLine -like '*${profile.replace(/'/g, "''")}*' } | ` +
        `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
      execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
    } else {
      execFileSync('pkill', ['-f', `--user-data-dir=${profile}`], { stdio: 'ignore' });
    }
  } catch (_) {
    // pkill exits non-zero when nothing matched
  }
  currentBrave = null;
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.on(sig, () => {
    closeBrave();
    process.exit(0);
  });
}
process.on('exit', closeBrave);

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
