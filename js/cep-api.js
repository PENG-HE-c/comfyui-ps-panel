// cep-api.js —— 最小 CEP 桥接：evalScript 调 PS + 本地文件读写（Node fs / cep.fs 双通道）
(function () {
    'use strict';

    function evalScript(script, callback) {
        if (window.__adobe_cep__ && window.__adobe_cep__.evalScript) {
            window.__adobe_cep__.evalScript(script, function (res) {
                // res 形如 {data: "..."} 或直接字符串
                var data = (res && typeof res === 'object' && 'data' in res) ? res.data : res;
                callback && callback(data);
            });
        } else if (window.CSInterface) {
            var cs = new CSInterface();
            cs.evalScript(script, callback || function () {});
        } else {
            callback && callback('__error__no_cep__');
        }
    }

    // 获取本扩展所在目录（从 index.html 的 file:// 路径推导）
    function extensionPath() {
        try {
            var p = window.location.href;
            if (p.indexOf('file://') === 0) p = p.slice(7);
            var cut = p.indexOf('index.html');
            if (cut >= 0) p = p.slice(0, cut);
            return decodeURIComponent(p).replace(/\\/g, '/').replace(/^\/+([A-Za-z]:)/, '$1');
        } catch (e) { return ''; }
    }

    // ---- 文件读写 ----
    function hasNodeFs() {
        return (typeof require !== 'undefined') && (function () {
            try { require('fs'); return true; } catch (e) { return false; }
        })();
    }
    function hasCepFs() { return !!(window.cep && window.cep.fs); }

    function fsReadB64(path) {
        // 返回 base64 字符串，失败返回 null
        try {
            if (hasNodeFs()) {
                var fs = require('fs');
                return fs.readFileSync(path).toString('base64');
            }
            if (hasCepFs()) {
                var r = window.cep.fs.readFile(path, 'base64');
                if (r && !r.err && r.data) return r.data;
                return null;
            }
            return null;
        } catch (e) { return null; }
    }

    function fsWriteB64(path, base64) {
        try {
            if (hasNodeFs()) {
                var fs = require('fs');
                fs.writeFileSync(path, Buffer.from(base64, 'base64'));
                return true;
            }
            if (hasCepFs()) {
                var r = window.cep.fs.writeFile(path, base64, 'base64');
                return !(r && r.err);
            }
            return false;
        } catch (e) { return false; }
    }

    // 列出目录下的 .json 工作流文件（排除 .bak），失败返回 null
    function fsListWorkflows(dir) {
        try {
            if (hasNodeFs()) {
                var fs = require('fs');
                var names = fs.readdirSync(dir);
                return names
                    .filter(function (n) { return /\.json$/i.test(n) && !/\.bak$/i.test(n); })
                    .sort();
            }
            return null;
        } catch (e) { return null; }
    }

    // 读取文本文件内容，失败返回 null
    function fsReadText(path) {
        try {
            if (hasNodeFs()) {
                var fs = require('fs');
                return fs.readFileSync(path, 'utf8');
            }
            return null;
        } catch (e) { return null; }
    }

    // 写入文本文件（UTF-8），成功返回 true
    function fsWriteText(path, text) {
        try {
            if (hasNodeFs()) {
                var fs = require('fs');
                fs.writeFileSync(path, String(text), 'utf8');
                return true;
            }
            if (hasCepFs()) {
                var r = window.cep.fs.writeFile(path, String(text), 'utf8');
                return !(r && r.err);
            }
            return false;
        } catch (e) { return false; }
    }

    // 递归创建目录，成功返回 true
    function fsMkdirp(dir) {
        try {
            if (!hasNodeFs()) return false;
            var fs = require('fs');
            fs.mkdirSync(dir, { recursive: true });
            return true;
        } catch (e) { return false; }
    }

    // 删除单个文件，成功返回 true（不存在也算成功）
    function fsRemove(path) {
        try {
            if (!hasNodeFs()) return false;
            var fs = require('fs');
            if (fs.existsSync(path)) fs.unlinkSync(path);
            return true;
        } catch (e) { return false; }
    }

    // 插件持久化数据目录：优先 %APPDATA%（重启/清理缓存不会丢），
    // 取不到时退回扩展安装目录下的 userdata
    var _dataDirCache = null;
    function dataDir() {
        if (_dataDirCache) return _dataDirCache;
        var base = '';
        try {
            if (typeof process !== 'undefined' && process.env && process.env.APPDATA) {
                base = String(process.env.APPDATA).replace(/\\/g, '/');
            }
        } catch (e) {}
        if (!base) {
            try {
                if (typeof process !== 'undefined' && process.env && process.env.HOME) {
                    base = String(process.env.HOME).replace(/\\/g, '/') + '/Library/Application Support';
                }
            } catch (e2) {}
        }
        var d = base
            ? base + '/comfyui-ps-panel'
            : (extensionPath() || '').replace(/[\/]+$/, '') + '/userdata';
        fsMkdirp(d);
        _dataDirCache = d;
        return d;
    }

    // 面板全部 localStorage 键值同步落盘（prefs.json），供重启/清理后恢复
    function kvPath() { return dataDir() + '/prefs.json'; }
    function kvLoad() {
        try {
            var t = fsReadText(kvPath());
            if (!t) return {};
            var o = JSON.parse(t);
            return (o && typeof o === 'object') ? o : {};
        } catch (e) { return {}; }
    }
    function kvSave(obj) {
        try {
            var text = JSON.stringify(obj || {});
            var p = kvPath();
            var tmp = p + '.tmp';
            if (fsWriteText(tmp, text)) {
                try {
                    require('fs').renameSync(tmp, p);
                    return true;
                } catch (eRename) {
                    try { require('fs').unlinkSync(p); } catch (eUnlink) {}
                    try { require('fs').renameSync(tmp, p); return true; } catch (eRename2) {}
                }
            }
            return fsWriteText(p, text);
        } catch (e) { return false; }
    }

    // 递归列出目录（含子目录）下 afterTs(毫秒) 之后修改的图片文件（按修改时间倒序），失败返回 []
    // Image Saver 等自定义节点会把图存到 output/子目录（如 FLUX/日期/），必须递归扫描
    function fsListImagesSince(dir, afterTs) {
        try {
            if (!hasNodeFs()) return [];
            var fs = require('fs');
            var out = [];
            function walk(d, depth) {
                if (depth > 5) return;
                var names;
                try { names = fs.readdirSync(d); } catch (e) { return; }
                names.forEach(function (n) {
                    var p = d.replace(/[\\/]+$/, '') + '/' + n;
                    var st;
                    try { st = fs.statSync(p); } catch (e) { return; }
                    if (st.isDirectory()) { walk(p, depth + 1); return; }
                    if (!/\.(png|webp|jpg|jpeg)$/i.test(n)) return;
                    if (st.mtimeMs >= afterTs) out.push(p);
                });
            }
            walk(dir, 0);
            out.sort(function (a, b) { return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs; });
            return out;
        } catch (e) { return []; }
    }

    function fsAvailable() { return hasNodeFs() || hasCepFs(); }

    // 递归统计目录内的文件数与总字节数（不跟随符号链接），失败返回 {files:0,bytes:0,err:...}
    function fsDirStats(dir) {
        var res = { files: 0, bytes: 0 };
        try {
            if (!hasNodeFs()) { res.err = 'no-fs'; return res; }
            var fs = require('fs');
            function walk(d) {
                var names;
                try { names = fs.readdirSync(d); } catch (e) { res.err = e.message; return; }
                for (var i = 0; i < names.length; i++) {
                    var p = d.replace(/[\\/]+$/, '') + '/' + names[i];
                    var st;
                    try { st = fs.lstatSync(p); } catch (e) { continue; }
                    if (st.isSymbolicLink()) continue;
                    if (st.isDirectory()) { walk(p); continue; }
                    if (st.isFile()) { res.files++; res.bytes += st.size; }
                }
            }
            if (fs.existsSync(dir)) walk(dir);
        } catch (e) { res.err = e.message; }
        return res;
    }

    // 递归永久删除目录内的所有文件（保留顶层目录本身，同时清掉被清空的子目录）
    // 返回 {removed: 删除文件数, failed: 失败数, bytes: 释放字节数}
    function fsClearDir(dir) {
        var res = { removed: 0, failed: 0, bytes: 0 };
        try {
            if (!hasNodeFs()) { res.failed = -1; return res; }
            var fs = require('fs');
            function walk(d) {
                var names;
                try { names = fs.readdirSync(d); } catch (e) { res.failed++; return; }
                for (var i = 0; i < names.length; i++) {
                    var p = d.replace(/[\\/]+$/, '') + '/' + names[i];
                    var st;
                    try { st = fs.lstatSync(p); } catch (e) { res.failed++; continue; }
                    if (st.isSymbolicLink()) { try { fs.unlinkSync(p); res.removed++; } catch (e2) { res.failed++; } continue; }
                    if (st.isDirectory()) {
                        walk(p);
                        // 子目录清空后一并删掉（顶级目录由调用方保留）
                        try {
                            if (fs.readdirSync(p).length === 0) fs.rmdirSync(p);
                        } catch (e3) {}
                        continue;
                    }
                    try {
                        fs.unlinkSync(p);
                        res.removed++;
                        res.bytes += st.size;
                    } catch (e4) { res.failed++; }
                }
            }
            if (fs.existsSync(dir)) walk(dir);
        } catch (e) { res.failed = -1; }
        return res;
    }

    // 自动定位 ComfyUI 的 workflows 目录（用户填写的目录失效时兜底）：
    // 1) 按常见安装结构精确匹配；2) 再扫各盘根目录下一层（限顶层文件夹），避免全盘深扫过慢。
    // 解决：重启后 CEP 的 localStorage（存于 %TEMP%\cep_cache）被清导致 wfDir 回退到失效默认路径、盘符变动、ComfyUI 被移动等问题。
    function fsFindWorkflows() {
        try {
            if (!hasNodeFs()) return null;
            var fs = require('fs');
            var hasJson = function (d) {
                try {
                    var ns = fs.readdirSync(d);
                    for (var i = 0; i < ns.length; i++) if (/\.json$/i.test(ns[i])) return true;
                } catch (e) {}
                return false;
            };
            var drives = [];
            for (var c = 65; c <= 90; c++) {
                var dr = String.fromCharCode(c) + ':\\';
                try { if (fs.existsSync(dr)) drives.push(dr); } catch (e) {}
            }
            var rels = [
                'AI/ComfyUI/ComfyUI/user/default/workflows',
                'AI/ComfyUI/user/default/workflows',
                'ComfyUI/ComfyUI/user/default/workflows',
                'ComfyUI/user/default/workflows',
                'ComfyUI-aki-h3/ComfyUI-aki-h3/ComfyUI/user/default/workflows',
                'AI/ComfyUI-aki-h3/ComfyUI-aki-h3/ComfyUI/user/default/workflows'
            ];
            var check = function (p) {
                try { if (fs.existsSync(p) && hasJson(p)) return p; } catch (e) {}
                return null;
            };
            // 桌面版（Electron）：工作流在基础目录 user/default/workflows（默认 %APPDATA%\ComfyUI）
            var envs = [];
            try {
                var e = (typeof process !== 'undefined' && process.env) ? process.env : {};
                if (e.APPDATA) envs.push(String(e.APPDATA).replace(/\\/g, '/'));
                if (e.LOCALAPPDATA) envs.push(String(e.LOCALAPPDATA).replace(/\\/g, '/'));
                if (e.USERPROFILE) envs.push(String(e.USERPROFILE).replace(/\\/g, '/') + '/Documents');
            } catch (e2) {}
            for (var q = 0; q < envs.length; q++) {
                var dHit = check(envs[q] + '/ComfyUI/user/default/workflows');
                if (dHit) return dHit;
            }
            for (var i = 0; i < drives.length; i++) {
                for (var j = 0; j < rels.length; j++) {
                    var hit = check(drives[i] + rels[j]);
                    if (hit) return hit;
                }
            }
            // 再扫每盘顶层目录（例如 I:\某文件夹\ComfyUI\ComfyUI\user\default\workflows）
            var sub = ['ComfyUI/ComfyUI/user/default/workflows', 'ComfyUI/user/default/workflows', 'user/default/workflows'];
            for (var k = 0; k < drives.length; k++) {
                var tops;
                try { tops = fs.readdirSync(drives[k]); } catch (e) { continue; }
                for (var m = 0; m < tops.length; m++) {
                    var base = drives[k] + tops[m] + '/';
                    for (var n = 0; n < sub.length; n++) {
                        var h2 = check(base + sub[n]);
                        if (h2) return h2;
                    }
                }
            }
            return null;
        } catch (e) { return null; }
    }

    // 弹一个 PS 原生对话框（用于报错/提示）
    function alert(title, msg) {
        evalScript('alert("' + String(title) + '\\n' + String(msg).replace(/"/g, '\\"') + '");', function(){});
    }

    window.PS = {
        evalScript: evalScript,
        extensionPath: extensionPath,
        fsReadB64: fsReadB64,
        fsWriteB64: fsWriteB64,
        fsListWorkflows: fsListWorkflows,
        fsReadText: fsReadText,
        fsWriteText: fsWriteText,
        fsMkdirp: fsMkdirp,
        fsRemove: fsRemove,
        dataDir: dataDir,
        kvLoad: kvLoad,
        kvSave: kvSave,
        fsListImagesSince: fsListImagesSince,
        fsAvailable: fsAvailable,
        fsFindWorkflows: fsFindWorkflows,
        fsDirStats: fsDirStats,
        fsClearDir: fsClearDir,
        alert: alert
    };
})();
