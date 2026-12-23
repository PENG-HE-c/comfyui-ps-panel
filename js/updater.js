// updater.js —— 在线更新：检查 GitHub / 国内镜像连通性 → 下载 main 分支压缩包 → 解压覆盖本地安装目录
// 同时兼容 CEP 面板（window.PanelUpdater）与 Node（module.exports，便于独立测试）
// 注意：CEP 开启 Node 后混合上下文里可能也有全局 module，必须优先挂到 window 上
(function (root, factory) {
    var api = factory();
    if (root && typeof window !== 'undefined' && root === window) {
        root.PanelUpdater = api;
    } else if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else if (root) {
        root.PanelUpdater = api;
    }
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this), function () {
    'use strict';

    var REPO = 'https://github.com/PENG-HE-c/comfyui-ps-panel';
    var MAX_BYTES = 150 * 1024 * 1024;

    // 更新源：GitHub 直连优先，不通时依次走国内镜像
    var SOURCES = [
        { name: 'GitHub', url: 'https://codeload.github.com/PENG-HE-c/comfyui-ps-panel/zip/refs/heads/main' },
        { name: '国内镜像 gh-proxy.com', url: 'https://gh-proxy.com/' + REPO + '/archive/refs/heads/main.zip' },
        { name: '国内镜像 ghfast.top', url: 'https://ghfast.top/' + REPO + '/archive/refs/heads/main.zip' },
        { name: '国内镜像 ghproxy.net', url: 'https://ghproxy.net/' + REPO + '/archive/refs/heads/main.zip' }
    ];

    function readU64(buf, off) {
        return buf.readUInt32LE(off) + buf.readUInt32LE(off + 4) * 4294967296;
    }

    // 安全的相对路径：stripTop=true 时去掉 GitHub zipball 顶层目录；拒绝 .. 与绝对路径
    function safeRelPath(rawName, stripTop) {
        var name = String(rawName || '').replace(/\\/g, '/');
        if (!name || name.charAt(0) === '/') return null;
        var segs = name.split('/');
        if (stripTop) {
            if (segs.length < 2) return null;
            segs.shift(); // 去掉 comfyui-ps-panel-main/
        }
        if (!segs.length) return null;
        for (var i = 0; i < segs.length; i++) {
            var s = segs[i];
            if (!s || s === '.' || s === '..') return null;
            if (/^[A-Za-z]:/.test(s)) return null;
        }
        return segs.join('/');
    }

    // 解析 ZIP（读取中央目录，支持 store / deflate 与 zip64）
    // opts.stripTop !== false 时按 GitHub zipball 规则去掉顶层目录；否则按 ZIP 原始根目录解压
    function extractZipWithOptions(zipBuf, opts) {
        var stripTop = !opts || opts.stripTop !== false;
        if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) throw new Error('不是有效的压缩包');
        if (zipBuf.readUInt32LE(0) !== 0x04034b50) throw new Error('不是有效的压缩包');

        var eocd = -1;
        var min = Math.max(0, zipBuf.length - 65557);
        for (var i = zipBuf.length - 22; i >= min; i--) {
            if (zipBuf.readUInt32LE(i) === 0x06054b50) {
                var commentLen = zipBuf.readUInt16LE(i + 20);
                if (i + 22 + commentLen === zipBuf.length) { eocd = i; break; }
            }
        }
        if (eocd < 0) throw new Error('压缩包目录缺失');

        var count = zipBuf.readUInt16LE(eocd + 10);
        var cdOffset = zipBuf.readUInt32LE(eocd + 16);

        if (count === 0xffff || cdOffset === 0xffffffff) {
            var locOff = eocd - 20;
            if (locOff >= 0 && zipBuf.readUInt32LE(locOff) === 0x07064b50) {
                var z64Off = readU64(zipBuf, locOff + 8);
                if (z64Off + 56 <= zipBuf.length && zipBuf.readUInt32LE(z64Off) === 0x06064b50) {
                    count = readU64(zipBuf, z64Off + 32);
                    cdOffset = readU64(zipBuf, z64Off + 48);
                }
            }
        }

        var zlib = require('zlib');
        var entries = [];
        var p = cdOffset;
        for (var n = 0; n < count; n++) {
            if (p + 46 > zipBuf.length || zipBuf.readUInt32LE(p) !== 0x02014b50) throw new Error('压缩包目录损坏');
            var flags = zipBuf.readUInt16LE(p + 8);
            var method = zipBuf.readUInt16LE(p + 10);
            var compSize = zipBuf.readUInt32LE(p + 20);
            var uncompSize = zipBuf.readUInt32LE(p + 24);
            var nameLen = zipBuf.readUInt16LE(p + 28);
            var extraLen = zipBuf.readUInt16LE(p + 30);
            var cmtLen = zipBuf.readUInt16LE(p + 32);
            var extAttrs = zipBuf.readUInt32LE(p + 38);
            var localOff = zipBuf.readUInt32LE(p + 42);
            var name = zipBuf.slice(p + 46, p + 46 + nameLen).toString('utf8');

            // zip64 扩展字段
            var ex = p + 46 + nameLen;
            var exEnd = ex + extraLen;
            while (ex + 4 <= exEnd) {
                var eid = zipBuf.readUInt16LE(ex);
                var esz = zipBuf.readUInt16LE(ex + 2);
                if (eid === 0x0001) {
                    var q = ex + 4;
                    if (uncompSize === 0xffffffff && q + 8 <= exEnd) { uncompSize = readU64(zipBuf, q); q += 8; }
                    if (compSize === 0xffffffff && q + 8 <= exEnd) { compSize = readU64(zipBuf, q); q += 8; }
                    if (localOff === 0xffffffff && q + 8 <= exEnd) { localOff = readU64(zipBuf, q); q += 8; }
                }
                ex += 4 + esz;
            }
            p += 46 + nameLen + extraLen + cmtLen;

            if (/\/$/.test(name)) continue; // 目录项
            // 跳过符号链接
            if (((extAttrs >>> 16) & 0xF000) === 0xA000) continue;
            var rel = safeRelPath(name, stripTop);
            if (!rel) continue;

            if (localOff + 30 > zipBuf.length || zipBuf.readUInt32LE(localOff) !== 0x04034b50) throw new Error('压缩包文件头损坏：' + rel);
            var lNameLen = zipBuf.readUInt16LE(localOff + 26);
            var lExtraLen = zipBuf.readUInt16LE(localOff + 28);
            var dataStart = localOff + 30 + lNameLen + lExtraLen;
            var dataEnd = dataStart + compSize;
            if (dataEnd > zipBuf.length) throw new Error('压缩包数据不完整：' + rel);
            var comp = zipBuf.slice(dataStart, dataEnd);
            var data;
            if (method === 0) {
                data = Buffer.from(comp);
            } else if (method === 8) {
                data = zlib.inflateRawSync(comp);
            } else {
                throw new Error('不支持的压缩方式（' + method + '）：' + rel);
            }
            if (data.length !== uncompSize) throw new Error('解压大小不匹配：' + rel);
            entries.push({ path: rel, data: data });
        }
        return entries;
    }

    function extractZip(zipBuf) {
        return extractZipWithOptions(zipBuf, { stripTop: true });
    }

    // 按 ZIP 原始根目录解压（用于 LibreHardwareMonitor 等普通 zip 包）
    function extractZipFlat(zipBuf) {
        return extractZipWithOptions(zipBuf, { stripTop: false });
    }

    // 将解压结果写入任意目标目录（覆盖同名文件，拒绝路径穿越）
    function writeEntries(targetDir, entries) {
        var fs = require('fs');
        var path = require('path');
        var root = normalizeDir(targetDir);
        if (!root) throw new Error('目标目录为空');
        fs.mkdirSync(root, { recursive: true });
        var resolvedRoot = path.resolve(root);
        var written = 0;
        var bytes = 0;
        for (var i = 0; i < entries.length; i++) {
            var en = entries[i];
            var rel = String(en.path || '').replace(/\\/g, '/');
            if (!rel || rel.charAt(0) === '/') throw new Error('压缩包包含非法路径：' + rel);
            var segs = rel.split('/');
            for (var s = 0; s < segs.length; s++) {
                if (!segs[s] || segs[s] === '.' || segs[s] === '..' || /^[A-Za-z]:/.test(segs[s])) {
                    throw new Error('压缩包包含非法路径：' + rel);
                }
            }
            var dest = path.resolve(root, rel.split('/').join(path.sep));
            if (dest.indexOf(resolvedRoot + path.sep) !== 0) {
                throw new Error('压缩包包含非法路径：' + rel);
            }
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, en.data);
            written++;
            bytes += en.data.length;
        }
        return { files: written, bytes: bytes };
    }

    function normalizeDir(dir) {
        return String(dir || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
    }

    // 仓库压缩包内容哈希：按相对路径排序后对 路径+长度+内容 计算 sha256
    function hashEntries(entries) {
        var crypto = require('crypto');
        var sorted = entries.slice().sort(function (a, b) { return a.path < b.path ? -1 : (a.path > b.path ? 1 : 0); });
        var h = crypto.createHash('sha256');
        for (var i = 0; i < sorted.length; i++) {
            var en = sorted[i];
            h.update(en.path, 'utf8');
            h.update('\0');
            h.update(String(en.data.length));
            h.update('\0');
            h.update(en.data);
            h.update('\0');
        }
        return h.digest('hex');
    }

    // 本地安装目录哈希：按同一份仓库文件清单读取本地文件计算，缺失文件视为不同
    function hashLocalEntries(targetDir, entries) {
        var fs = require('fs');
        var path = require('path');
        var crypto = require('crypto');
        var root = normalizeDir(targetDir);
        var sorted = entries.slice().sort(function (a, b) { return a.path < b.path ? -1 : (a.path > b.path ? 1 : 0); });
        var h = crypto.createHash('sha256');
        for (var i = 0; i < sorted.length; i++) {
            var en = sorted[i];
            var dest = path.resolve(root, en.path.split('/').join(path.sep));
            var buf = null;
            try { buf = fs.readFileSync(dest); } catch (e) { buf = null; }
            if (!buf) {
                h.update('MISSING\0');
                continue;
            }
            h.update(en.path, 'utf8');
            h.update('\0');
            h.update(String(buf.length));
            h.update('\0');
            h.update(buf);
            h.update('\0');
        }
        return h.digest('hex');
    }

    // 将解压出的文件覆盖写入安装目录
    function applyFiles(targetDir, entries) {
        var fs = require('fs');
        var path = require('path');
        var root = normalizeDir(targetDir);
        if (!root) throw new Error('无法定位插件安装目录');
        if (!fs.existsSync(root)) throw new Error('插件安装目录不存在：' + root);
        if (!fs.existsSync(path.join(root, 'index.html')) && !fs.existsSync(path.join(root, 'CSXS', 'manifest.xml'))) {
            throw new Error('目标目录不是插件安装目录：' + root);
        }
        var resolvedRoot = path.resolve(root);
        var written = 0;
        var bytes = 0;
        for (var i = 0; i < entries.length; i++) {
            var en = entries[i];
            var dest = path.resolve(root, en.path.split('/').join(path.sep));
            if (dest !== resolvedRoot && dest.indexOf(resolvedRoot + path.sep) !== 0) {
                throw new Error('压缩包包含非法路径：' + en.path);
            }
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, en.data);
            written++;
            bytes += en.data.length;
        }
        return { files: written, bytes: bytes };
    }

    function downloadRec(url, timeoutMs, depth, state) {
        return new Promise(function (resolve, reject) {
            if (depth > 5) { reject(new Error('重定向次数过多')); return; }
            var urlMod, mod, u;
            try {
                urlMod = require('url');
                u = urlMod.parse(url);
                mod = /^http:/i.test(url) ? require('http') : require('https');
            } catch (e) { reject(e); return; }
            var req = mod.request({
                protocol: u.protocol,
                hostname: u.hostname,
                port: u.port || (u.protocol === 'https:' ? 443 : 80),
                path: u.path,
                method: 'GET',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                    'Accept': 'application/zip,application/octet-stream,*/*',
                    'Accept-Encoding': 'identity'
                },
                timeout: timeoutMs
            }, function (res) {
                var status = res.statusCode || 0;
                if (status >= 300 && status < 400 && res.headers.location) {
                    res.resume();
                    var next;
                    try { next = urlMod.resolve(url, res.headers.location); } catch (e) { reject(e); return; }
                    downloadRec(next, timeoutMs, depth + 1, state).then(resolve, reject);
                    return;
                }
                if (status !== 200) { res.resume(); reject(new Error('HTTP ' + status)); return; }
                var chunks = [];
                var size = 0;
                res.on('data', function (c) {
                    size += c.length;
                    if (size > MAX_BYTES) { req.destroy(new Error('压缩包过大')); return; }
                    chunks.push(c);
                });
                res.on('end', function () { resolve(Buffer.concat(chunks)); });
                res.on('error', reject);
            });
            if (state) state.req = req;
            req.on('timeout', function () { req.destroy(new Error('连接超时')); });
            req.on('error', reject);
            req.end();
        });
    }

    // timeoutMs：空闲超时；totalTimeoutMs：单源总时长上限（防止慢速连接无限拖住）
    function download(url, timeoutMs, totalTimeoutMs) {
        var idle = timeoutMs || 15000;
        var total = totalTimeoutMs || 120000;
        var state = { req: null };
        return new Promise(function (resolve, reject) {
            var done = false;
            var timer = setTimeout(function () {
                if (done) return;
                done = true;
                try { if (state.req) state.req.destroy(new Error('下载超时')); } catch (e) {}
                reject(new Error('下载超时'));
            }, total);
            downloadRec(url, idle, 0, state).then(function (buf) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve(buf);
            }, function (err) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                reject(err);
            });
        });
    }

    // 主入口：依次尝试各更新源，连通并下载成功后覆盖安装目录
    // opts = { targetDir, onProgress(msg, level), timeoutMs }
    async function update(opts) {
        opts = opts || {};
        var targetDir = normalizeDir(opts.targetDir);
        var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
        var timeoutMs = opts.timeoutMs || 15000;
        var fs = require('fs');
        var pathMod = require('path');

        if (!targetDir) {
            var e0 = new Error('无法定位插件安装目录');
            e0.code = 'LOCAL';
            throw e0;
        }
        if (!fs.existsSync(targetDir) || (!fs.existsSync(pathMod.join(targetDir, 'index.html')) && !fs.existsSync(pathMod.join(targetDir, 'CSXS', 'manifest.xml')))) {
            var e1 = new Error('目标目录不是插件安装目录：' + targetDir);
            e1.code = 'LOCAL';
            throw e1;
        }

        var errors = [];
        var list = opts.sources || SOURCES;
        for (var i = 0; i < list.length; i++) {
            var src = list[i];
            var buf;
            try {
                onProgress('正在检查连通性：' + src.name + '…', 'info');
                buf = await download(src.url, timeoutMs, opts.totalTimeoutMs);
            } catch (e) {
                errors.push(src.name + '：' + (e && e.message ? e.message : e));
                onProgress(src.name + ' 不可用（' + (e && e.message ? e.message : e) + '），尝试下一个更新源…', 'warn');
                continue;
            }
            var entries;
            try {
                entries = extractZip(buf);
                if (!entries.length) throw new Error('压缩包内没有文件');
            } catch (eZip) {
                errors.push(src.name + '：' + (eZip && eZip.message ? eZip.message : eZip));
                onProgress(src.name + ' 返回的文件无效，尝试下一个更新源…', 'warn');
                continue;
            }
            var remoteHash = hashEntries(entries);
            // 仅检测模式（自动更新）：仓库哈希与本地目录一致则跳过覆盖
            if (opts.skipIfSame) {
                var localHash = hashLocalEntries(targetDir, entries);
                onProgress('已比对仓库与本地文件哈希', 'info');
                if (remoteHash === localHash) {
                    return { source: src.name, upToDate: true, hash: remoteHash, files: entries.length, bytes: 0, targetDir: targetDir };
                }
            }
            onProgress('下载成功（' + src.name + '），正在解压并覆盖安装目录…', 'info');
            try {
                var w = applyFiles(targetDir, entries);
                return { source: src.name, upToDate: false, hash: remoteHash, files: w.files, bytes: w.bytes, targetDir: targetDir };
            } catch (eWrite) {
                var ew = new Error((eWrite && eWrite.message) || String(eWrite));
                ew.code = 'LOCAL';
                throw ew;
            }
        }
        var err = new Error('无法连接 GitHub 或国内镜像');
        err.code = 'NETWORK';
        err.details = errors;
        throw err;
    }

    return {
        REPO: REPO,
        SOURCES: SOURCES,
        extractZip: extractZip,
        extractZipFlat: extractZipFlat,
        writeEntries: writeEntries,
        applyFiles: applyFiles,
        hashEntries: hashEntries,
        hashLocalEntries: hashLocalEntries,
        download: download,
        update: update
    };
});