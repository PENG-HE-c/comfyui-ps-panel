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

        function isPluginDir(target) {
            if (!target) return false;
            var resolved = path.resolve(String(target));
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

        function cleanTempArtifacts() {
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
                            var cacheTarget = path.join(cacheRoot, cn);
                            candidates.push(cacheTarget);
                            // 当前 CEP 进程会占用缓存文件，不记录逐个锁文件报错，留给延迟清理
                            removeTreeSafe(cacheTarget, []);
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
                        removeTreeSafe(full, []);
                        continue;
                    }
                    if (tl === 'livepaint_capture.jpg') {
                        candidates.push(full);
                        try { if (fs.statSync(full).isFile()) fs.unlinkSync(full); } catch (e1) {}
                        continue;
                    }
                    for (var k = 0; k < prefixes.length; k++) {
                        if (tl.indexOf(prefixes[k]) === 0) {
                            candidates.push(full);
                            try { if (fs.statSync(full).isFile()) fs.unlinkSync(full); } catch (e2) {}
                            break;
                        }
                    }
                }
            } catch (e3) {}

            var left = [];
            for (var n = 0; n < candidates.length; n++) {
                try { if (fs.existsSync(candidates[n])) left.push(candidates[n]); } catch (e4) {}
            }
            return left;
        }

        function scheduleDeferredRemoval(targets, errors) {
            if (!targets || !targets.length) return false;
            if (typeof env.deferLauncher === 'function') {
                try {
                    env.deferLauncher(targets);
                    return true;
                } catch (e) {
                    errors.push('安排延迟清理失败：' + (e.message || e));
                    return false;
                }
            }
            if (!childProcess || typeof childProcess.spawn !== 'function') return false;
            var script = [
                "$ErrorActionPreference = 'SilentlyContinue'",
                '$targets = @(' + targets.map(psQuote).join(', ') + ')',
                'for ($i = 0; $i -lt 3600; $i++) {',
                '  $left = $false',
                '  foreach ($p in $targets) {',
                '    if (Test-Path -LiteralPath $p) {',
                '      try { Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction Stop } catch {}',
                '      if (Test-Path -LiteralPath $p) { $left = $true }',
                '    }',
                '  }',
                '  if (-not $left) { break }',
                '  Start-Sleep -Seconds 2',
                '}'
            ].join('\r\n');
            try {
                var encoded = Buffer.from(script, 'utf16le').toString('base64');
                var child = childProcess.spawn('powershell.exe', [
                    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                    '-WindowStyle', 'Hidden', '-EncodedCommand', encoded
                ], { detached: true, stdio: 'ignore', windowsHide: true });
                if (child && typeof child.unref === 'function') child.unref();
                return true;
            } catch (e2) {
                errors.push('启动延迟清理进程失败：' + (e2.message || e2));
                return false;
            }
        }

        function removePluginFiles(opts) {
            opts = opts || {};
            var errors = [];
            var result = { errors: errors, deferred: false, leftovers: [], validExtension: false, validData: false };
            var ext = opts.extensionDir ? path.resolve(String(opts.extensionDir)) : '';
            var data = opts.dataDir ? path.resolve(String(opts.dataDir)) : '';

            if (ext && isPluginDir(ext)) result.validExtension = true;
            else if (ext) errors.push('安全校验未通过，未删除安装目录：' + ext);

            if (data && isPluginDir(data)) result.validData = true;
            else if (data) errors.push('安全校验未通过，未删除数据目录：' + data);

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