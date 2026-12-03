#!/usr/bin/env node
// TV dev server: serves a build directory over the LAN and injects a tiny
// remote logger into index.html, so a real VIDAA TV (browser or a Sidee /
// launcher tile pointed at http://<pc-ip>:<port>/) streams its console,
// errors, environment and meta_details state back to this terminal.
//
//   node scripts/tv-dev-server.mjs [--dir app] [--port 8080] [--stremio-server URL]
//
// Logs are printed and appended to logs/tv-<date>.jsonl. Dev-only tool:
// nothing here ships in the production build.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const args = process.argv.slice(2);
function arg(name, def) {
    const i = args.indexOf('--' + name);
    return i !== -1 && args[i + 1] ? args[i + 1] : def;
}
const ROOT = path.resolve(arg('dir', 'app'));
const PORT = parseInt(arg('port', '8080'), 10);
// Streaming server the TV should use. Injected as ?server= on page loads
// that lack it (tiles registered without &server= still get it).
const STREMIO_SERVER = arg('stremio-server', process.env.STREMIO_SERVER || '');
const LOG_DIR = path.resolve('logs');
fs.mkdirSync(LOG_DIR, { recursive: true });
const LOG_FILE = path.join(LOG_DIR, 'tv-' + new Date().toISOString().slice(0, 10) + '.jsonl');

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
    '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'
};

// ES5 only: VIDAA engines can be old. Runs before any app script.
const LOGGER = `<script>(function(){
var Q=[],T=null,SEQ=0,START=Date.now();
function s(v){try{if(v instanceof Error)return v.name+': '+v.message+(v.stack?'\\n'+v.stack:'');if(typeof v==='object')return JSON.stringify(v).slice(0,4000);return String(v);}catch(e){return '[unserializable]';}}
function flush(){T=null;if(!Q.length)return;var b=Q;Q=[];try{var x=new XMLHttpRequest();x.open('POST','/__log',true);x.setRequestHeader('Content-Type','text/plain');x.send(JSON.stringify(b));}catch(e){}}
function send(kind,data){Q.push({seq:SEQ++,t:Date.now()-START,hash:location.hash,kind:kind,data:data});if(!T)T=setTimeout(flush,500);}
window.__tvlog=send;
['log','info','warn','error'].forEach(function(l){var o=console[l];console[l]=function(){var a=[];for(var i=0;i<arguments.length;i++)a.push(s(arguments[i]));send('console.'+l,a.join(' '));return o&&o.apply(console,arguments);};});
window.addEventListener('error',function(e){send('window.error',{msg:e.message,src:e.filename,line:e.lineno,col:e.colno,stack:e.error&&e.error.stack,target:e.target&&e.target.tagName&&(e.target.src||e.target.href)});},true);
window.addEventListener('unhandledrejection',function(e){send('unhandledrejection',s(e.reason));});
var env={ua:navigator.userAgent,url:location.href,screen:screen.width+'x'+screen.height,inner:innerWidth+'x'+innerHeight,dpr:devicePixelRatio,
 mem:performance.memory?{used:performance.memory.usedJSHeapSize,limit:performance.memory.jsHeapSizeLimit}:null,
 deviceMemory:navigator.deviceMemory,cores:navigator.hardwareConcurrency,
 hisense:Object.keys(window).filter(function(k){return /^(Hisense_|HiUtils_|vowOS|omi_)/.test(k);}).slice(0,80),
 wasm:typeof WebAssembly==='object',sw:'serviceWorker' in navigator,worker:typeof Worker==='function',
 ls:(function(){try{localStorage.setItem('__t','1');localStorage.removeItem('__t');return true;}catch(e){return s(e);}})(),
 idb:typeof indexedDB==='object'};
try{env.wasmRefTypes=WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,111,3,2,1,0,10,6,1,4,0,208,111,11]));}catch(e){env.wasmRefTypes=s(e);}
try{if(window.Hisense_GetOSVersion)env.osVersion=Hisense_GetOSVersion();}catch(e){env.osVersion=s(e);}
try{if(window.Hisense_GetModelName)env.model=Hisense_GetModelName();}catch(e){}
try{if(window.Hisense_GetBrand)env.brand=Hisense_GetBrand();}catch(e){}
send('env',env);
window.addEventListener('hashchange',function(){send('route',location.hash);});
// meta_details snapshot every 3 s while on a details route
setInterval(function(){
 if(location.hash.indexOf('#/detail/')!==0)return;
 var RT=window.__vidaaRuntime;if(!(RT&&RT.core&&RT.core.getState))return send('md','core unavailable');
 RT.core.getState('meta_details').then(function(st){
  var mi=st&&st.metaItem,c=mi&&mi.content,m=c&&c.content;
  send('md',{selected:st&&st.selected,metaType:c&&c.type,metaErr:c&&c.type!=='Ready'?m:undefined,
   videos:m&&m.videos?m.videos.length:null,
   streams:(st&&st.streams||[]).map(function(x){return (x.addon&&x.addon.manifest.id)+':'+(x.content&&x.content.type);}),
   dom:document.body?document.body.innerText.slice(0,300):null,
   mem:performance.memory?Math.round(performance.memory.usedJSHeapSize/1048576)+'MB':null});
 },function(e){send('md.error',s(e));});
},3000);
// streaming server + settings once, after boot
setTimeout(function(){
 var RT=window.__vidaaRuntime;if(!(RT&&RT.core&&RT.core.getState))return;
 RT.core.getState('ctx').then(function(c){var st=c&&c.profile&&c.profile.settings||{};
  send('ctx',{auth:!!(c&&c.profile&&c.profile.auth),serverUrl:st.streamingServerUrl,addons:(c&&c.profile&&c.profile.addons||[]).map(function(a){return a.manifest.id;})});},function(e){send('ctx.error',s(e));});
 RT.core.getState('streaming_server').then(function(ss){send('streaming_server',ss);},function(e){send('streaming_server.error',s(e));});
},6000);
// player snapshot every 5 s while on a player route
setInterval(function(){
 if(location.hash.indexOf('#/player/')!==0)return;
 var v=document.querySelector('video'),snap={};
 if(v){var b=[];for(var i=0;i<v.buffered.length;i++)b.push(Math.round(v.buffered.start(i))+'-'+Math.round(v.buffered.end(i)));
  snap.video={t:Math.round(v.currentTime),dur:Math.round(v.duration||0),paused:v.paused,ready:v.readyState,net:v.networkState,buf:b.join(','),src:(v.currentSrc||'').slice(0,200),err:v.error&&v.error.code};}
 else snap.video=null;
 var RT=window.__vidaaRuntime;if(!(RT&&RT.core&&RT.core.getState))return send('player',snap);
 RT.core.getState('player').then(function(p){var sel=p&&p.selected,str=sel&&sel.stream;
  snap.stream=str?{infoHash:str.infoHash,fileIdx:str.fileIdx,url:str.url&&str.url.slice(0,160),name:str.name,title:(str.title||str.description||'').slice(0,160)}:null;
  snap.type=sel&&sel.metaRequest&&sel.metaRequest.path&&sel.metaRequest.path.type;
  send('player',snap);},function(e){snap.err=s(e);send('player',snap);});
},5000);
})();</script>`;

function lanIps() {
    const out = [];
    for (const list of Object.values(os.networkInterfaces())) {
        for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
    return out;
}

function logLine(entry) {
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
    const d = typeof entry.data === 'string' ? entry.data : JSON.stringify(entry.data);
    const tag = entry.kind.padEnd(18);
    console.log(`[${entry.ip}] +${String(entry.t).padStart(6)}ms ${tag} ${entry.hash || ''} ${d}`.slice(0, 2000));
}

// Containment by path boundaries, not string prefix: with ROOT ".../app" a
// prefix check also accepted ".../app-backup/..." (reachable through an
// encoded slash, "/..%2fapp-backup%2fsecret").
function insideRoot(file) {
    const rel = path.relative(ROOT, file);
    if (rel === '') return true;
    return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

http.createServer((req, res) => {
    // Malformed request URLs (bad percent-encoding, an unparsable host) used
    // to throw here, outside any handler — one bad request killed the server
    // and every TV's logging session with it. Answer 400 instead.
    let url, rel;
    try {
        url = new URL(req.url, 'http://x');
        rel = decodeURIComponent(url.pathname);
    } catch (e) {
        console.log(`[http] 400 ${req.url} (${e.message})`);
        res.writeHead(400); res.end('bad request'); return;
    }
    if (req.method === 'POST' && url.pathname === '/__log') {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
        req.on('end', () => {
            try {
                for (const e of JSON.parse(body)) logLine({ ...e, ip: req.socket.remoteAddress });
            } catch (e) { console.log('[log] bad payload', e.message); }
            res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
            res.end();
        });
        return;
    }
    if (rel.endsWith('/')) rel += 'index.html';
    if (STREMIO_SERVER && rel.endsWith('/index.html') && !url.searchParams.has('server')) {
        url.searchParams.set('server', STREMIO_SERVER);
        const to = url.pathname + url.search;
        console.log(`[http] 302 ${req.url} -> ${to}`);
        res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
        res.end();
        return;
    }
    const file = path.join(ROOT, rel);
    if (!insideRoot(file)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, buf) => {
        if (err) {
            console.log(`[http] 404 ${req.url}`);
            res.writeHead(404); res.end('not found'); return;
        }
        const ext = path.extname(file).toLowerCase();
        const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' };
        if (ext === '.html') {
            let html = buf.toString('utf8');
            html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + LOGGER) : LOGGER + html;
            buf = Buffer.from(html, 'utf8');
            console.log(`[http] page ${req.url} <- ${req.socket.remoteAddress} ${req.headers['user-agent'] || ''}`);
        }
        res.writeHead(200, headers);
        res.end(buf);
    });
}).listen(PORT, '0.0.0.0', () => {
    console.log(`Serving ${ROOT}`);
    for (const ip of lanIps()) console.log(`  TV URL: http://${ip}:${PORT}/`);
    console.log(`Logs -> ${LOG_FILE}`);
    console.log(`Streaming server -> ${STREMIO_SERVER || '(app default)'}`);
});
