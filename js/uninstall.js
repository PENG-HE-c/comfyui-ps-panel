// uninstall.js —— 完整卸载插件的文件清理逻辑（独立模块，便于本地测试）
(function () {
    'use strict';

    function psQuote(s) {
        return "'" + String(s).replace(/'/g, "''") + "'";
    }

    function create(env) {
        env = env || {};
        var fs = env.fs || require('fs');
        var path = env.path || require('path');
        var os = env.os || require('os');
        var childProcess = env.childProcess || require('child_process');
        var bundleId = env.bundleId || 'com.doubao.comfyui-ps-bridge';
        var tempRoot = env.tempRoot || os.tmpdir();

        function normalizePath(target) {
            var s = String(target || '');
            if (/^\/+[A-Za-z]:/.test(s)) s = s.replace(/^\/+/, '');
            return path.resolve(s);
        }

        function isPluginDir(target) {
            if (!target) return false;
            var resolved = normalizePath(target);
            var parsed = path.parse(resolved);
            if (!parsed || !parsed.root) return false;
            if (resolved.length <= parsed.root.length) return false;
            return path.basename(resolved).toLowerCase().indexOf('comfyui-ps-panel') !== -1;
        }

        function removeTreeSafe(target, errors) {
            if (!target) return false;
            var st;
            try {
                if (!fs.existsSync(target)) return true;
                st = fs.lstatSync(target);
            } catch (e) {
                errors.push('检查失败：' + target + '（' + (e.message || e) + '）');
                return false;
            }
            try {
                if (st.isSymbolicLink()) {
                    fs.unlinkSync(target);
                    return !fs.existsSync(target);
                }
                if (st.isDirectory()) {
                    var names = [];
                    try { names = fs.readdirSync(target); } catch (e) {
                        errors.push('读取目录失败：' + target + '（' + (e.message || e) + '）');
                        return false;
                    }
                    for (var i = 0; i < names.length; i++) {
                        removeTreeSafe(path.join(target, names[i]), errors);
                    }
                    try { fs.rmdirSync(target); } catch (e2) {
                        if (fs.existsSync(target)) errors.push('删除目录失败：' + target + '（' + (e2.message || e2) + '）');
                    }
                } else {
                    try { fs.unlinkSync(target); } catch (e3) {
                        if (fs.existsSync(target)) errors.push('删除文件失败：' + target + '（' + (e3.message || e3) + '）');
                    }
                }
            } catch (e4) {
                errors.push('删除失败：' + target + '（' + (e4.message || e4) + '）');
            }
            return !fs.existsSync(target);
        }

        function collectTempTargets() {
            var candidates = [];
            if (!tempRoot || !fs.existsSync(tempRoot)) return [];
            var cacheRoot = path.join(tempRoot, 'cep_cache');
            try {
                if (fs.existsSync(cacheRoot) && fs.statSync(cacheRoot).isDirectory()) {
                    var cacheNames = fs.readdirSync(cacheRoot);
                    for (var i = 0; i < cacheNames.length; i++) {
                        var cn = String(cacheNames[i]);
                        var cl = cn.toLowerCase();
                        if (cl.indexOf(bundleId) !== -1 || cl.indexOf('comfyui-ps-panel') !== -1) {
                            candidates.push(path.join(cacheRoot, cn));
                        }
                    }
                }
            } catch (e) {}

            var prefixes = [
                'mask_preview_', 'ps_ref_thumb_', 'live_sync_', 'ps_in_', 'ps_ref_', 'ps_out_',
                'api_active_', 'api_selection_', 'api_auto_capture_', 'api_output_', 'gemini_output_'
            ];
            try {
                var tempNames = fs.readdirSync(tempRoot);
                for (var j = 0; j < tempNames.length; j++) {
                    var tn = String(tempNames[j]);
                    var tl = tn.toLowerCase();
                    var full = path.join(tempRoot, tn);
                    if (tl.indexOf(bundleId) !== -1) {
                        candidates.push(full);
                        continue;
                    }
                    if (tl === 'livepaint_capture.jpg') {
                        candidates.push(full);
                        continue;
                    }
                    for (var k = 0; k < prefixes.length; k++) {
                        if (tl.indexOf(prefixes[k]) === 0) {
                            try { if (fs.statSync(full).isFile()) candidates.push(full); } catch (e1) {}
                            break;
                        }
                    }
                }
            } catch (e3) {}

            var existing = [];
            for (var n = 0; n < candidates.length; n++) {
                try { if (fs.existsSync(candidates[n])) existing.push(candidates[n]); } catch (e4) {}
            }
            return existing;
        }

        function cleanTempArtifacts() {
            var candidates = collectTempTargets();
            for (var i = 0; i < candidates.length; i++) {
                // 当前 CEP 进程会占用缓存文件，不记录逐个锁文件报错，留给延迟清理
                removeTreeSafe(candidates[i], []);
            }
            var left = [];
            for (var n = 0; n < candidates.length; n++) {
                try { if (fs.existsSync(candidates[n])) left.push(candidates[n]); } catch (e4) {}
            }
            return left;
        }

        function scheduleDeferredRemoval(targets, errors, waitPid, waitName) {
            if (!targets || !targets.length) return false;
            if (typeof env.deferLauncher === 'function') {
                try {
                    env.deferLauncher(targets, { waitPid: waitPid || 0, waitName: waitName || 'Photoshop.exe' });
                    return true;
                } catch (e) {
                    errors.push('安排延迟清理失败：' + (e.message || e));
                    return false;
                }
            }
            if (!childProcess || typeof childProcess.spawnSync !== 'function') return false;
            var batchPath = path.join(tempRoot, 'comfyui-ps-panel-uninstall-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.cmd');
            try {
                if (!fs.existsSync(tempRoot)) fs.mkdirSync(tempRoot, { recursive: true });
                var batchLines = ['@echo off', 'chcp 65001 >nul', 'setlocal'];
                var waitPidNum = parseInt(waitPid, 10) || 0;
                if (waitPidNum > 0) {
                    var procName = /^[A-Za-z0-9_.-]+$/.test(String(waitName || 'Photoshop.exe')) ? String(waitName || 'Photoshop.exe') : 'Photoshop.exe';
                    // 先等待 Photoshop 完全退出，再开始删除插件相关文件
                    batchLines.push(':waitps');
                    batchLines.push('tasklist /FI "PID eq ' + waitPidNum + '" /NH 2>nul | find /I "' + procName + '" >nul');
                    batchLines.push('if errorlevel 1 goto :psgone');
                    batchLines.push('ping -n 3 127.0.0.1 >nul');
                    batchLines.push('goto :waitps');
                    batchLines.push(':psgone');
                    batchLines.push('ping -n 2 127.0.0.1 >nul');
                }
                var batchTargets = targets.map(function (t) {
                    return '"' + String(t).replace(/%/g, '%%').replace(/"/g, '') + '"';
                });
                batchLines.push('for /L %%i in (1,1,21600) do (');
                for (var i = 0; i < batchTargets.length; i++) {
                    batchLines.push('  if exist ' + batchTargets[i] + ' rd /s /q ' + batchTargets[i] + ' >nul 2>&1');
                    batchLines.push('  if exist ' + batchTargets[i] + ' del /f /q /s ' + batchTargets[i] + ' >nul 2>&1');
                }
                batchLines.push('  ' + batchTargets.map(function (q) { return 'if not exist ' + q; }).join(' ') + ' goto :done');
                batchLines.push('  ping -n 3 127.0.0.1 >nul');
                batchLines.push(')');
                batchLines.push(':done');
                batchLines.push('(goto) 2>nul & del /f /q "%~f0" >nul 2>&1');
                fs.writeFileSync(batchPath, batchLines.join('\r\n') + '\r\n', 'utf8');
            } catch (e0) {
                errors.push('创建延迟清理脚本失败：' + (e0.message || e0));
                return false;
            }

            // 用 WMI 启动独立 cmd 进程（不在 Photoshop 进程树内，关闭 Photoshop 后仍会继续清理）
            var wmicList = [];
            try {
                var sysRoot = (typeof process !== 'undefined' && process.env && process.env.SystemRoot) || 'C:\\Windows';
                wmicList.push(path.join(sysRoot, 'System32', 'wbem', 'WMIC.exe'));
            } catch (e1) {}
            wmicList.push('wmic.exe');
            var launched = false;
            var lastErr = '';
            for (var w = 0; w < wmicList.length && !launched; w++) {
                try {
                    var res = childProcess.spawnSync(wmicList[w], ['process', 'call', 'create', 'cmd.exe /c "' + batchPath + '"'], {
                        encoding: 'utf8', windowsHide: true, timeout: 45000
                    });
                    var out = String((res && res.stdout) || '') + String((res && res.stderr) || '');
                    if (res && !res.error && /ReturnValue\s*=\s*0\b/.test(out)) launched = true;
                    else {
                        lastErr = (res && res.error && res.error.message) || out || ('exit ' + (res && res.status));
                        if (res && res.error && res.error.code === 'ETIMEDOUT') break;
                    }
                } catch (e2) {
                    lastErr = e2.message || String(e2);
                }
            }
            if (!launched) {
                try { fs.unlinkSync(batchPath); } catch (e3) {}
                errors.push('启动延迟清理进程失败：' + (lastErr || 'WMI 不可用'));
                return false;
            }
            return true;
        }

        function removePluginFiles(opts) {
            opts = opts || {};
            var errors = [];
            var result = { errors: errors, deferred: false, leftovers: [], validExtension: false, validData: false };
            var ext = opts.extensionDir ? normalizePath(opts.extensionDir) : '';
            var data = opts.dataDir ? normalizePath(opts.dataDir) : '';

            if (ext && isPluginDir(ext)) result.validExtension = true;
            else if (ext) errors.push('安全校验未通过，未删除安装目录：' + ext);

            if (data && isPluginDir(data)) result.validData = true;
            else if (data) errors.push('安全校验未通过，未删除数据目录：' + data);

            if (opts.deferAll) {
                // 先关闭 Photoshop，待其进程完全退出后再由后台批处理删除全部插件相关文件
                var deferTargets = collectTempTargets();
                if (result.validData && fs.existsSync(data)) deferTargets.push(data);
                if (result.validExtension && fs.existsSync(ext)) deferTargets.push(ext);
                result.leftovers = deferTargets;
                if (deferTargets.length) {
                    result.deferred = scheduleDeferredRemoval(deferTargets, errors, opts.waitPid, opts.waitName);
                }
                result.removedExtension = false;
                result.removedData = false;
                return result;
            }

            var tempLeftovers = cleanTempArtifacts();

            if (result.validData) removeTreeSafe(data, errors);
            if (result.validExtension) removeTreeSafe(ext, errors);

            var leftovers = tempLeftovers.slice();
            if (result.validData && fs.existsSync(data)) leftovers.push(data);
            if (result.validExtension && fs.existsSync(ext)) leftovers.push(ext);
            result.leftovers = leftovers;
            if (leftovers.length) {
                result.deferred = scheduleDeferredRemoval(leftovers, errors);
            }
            result.removedExtension = result.validExtension && !fs.existsSync(ext);
            result.removedData = result.validData && !fs.existsSync(data);
            return result;
        }

        return {
            removePluginFiles: removePluginFiles,
            isPluginDir: isPluginDir
        };
    }

    window.ComfyUninstaller = { create: create };
})();