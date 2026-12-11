// comfyui.js —— ComfyUI HTTP API 客户端
// 负责：上传图片 / 提交工作流 / 轮询结果 / 下载结果图
(function () {
    'use strict';

    function norm(url) {
        return String(url).replace(/\/+$/, '');
    }

    // 检查服务是否在线
    function ping(server) {
        return fetch(norm(server) + '/system_stats')
            .then(function (r) { return r.ok ? r.json() : Promise.reject('HTTP ' + r.status); });
    }

    // 解析出可用的服务地址：若填了 https 但连不上，自动回退到 http
    function resolve(server) {
        var base = norm(server);
        if (base.indexOf('https://') === 0) {
            var httpAlt = 'http://' + base.slice(8);
            return ping(base)
                .then(function () { return base; })
                .catch(function () { return ping(httpAlt).then(function () { return httpAlt; }); });
        }
        return ping(base).then(function () { return base; });
    }

    // base64 -> 上传到 ComfyUI input 目录，返回文件名
    // 用 Node http 模块直接上传：CEF 的 atob/Blob/fetch 在 CEP 面板里会导致页面重载，改用 Node 通道绕开
    function uploadImage(server, base64, filename) {
        return new Promise(function (resolve) {
            try {
                var url = norm(server) + '/upload/image?overwrite=true&type=input&filename=' + encodeURIComponent(filename);
                var m = /^(https?):\/\/([^\/]+)(\/.*)$/.exec(url);
                if (!m) { resolve(null); return; }
                var proto = m[1];
                var hostPort = m[2];
                var path = m[3];
                var host = hostPort;
                var port = (proto === 'https') ? 443 : 80;
                var idx = hostPort.indexOf(':');
                if (idx >= 0) { host = hostPort.slice(0, idx); port = parseInt(hostPort.slice(idx + 1), 10); }

                var buf = Buffer.from(base64, 'base64');
                var boundary = '----comfyps' + Date.now();
                var pre = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="image"; filename="' + filename + '"\r\nContent-Type: image/png\r\n\r\n', 'utf8');
                var post = Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8');
                var body = Buffer.concat([pre, buf, post]);

                var lib = (proto === 'https') ? require('https') : require('http');
                var req = lib.request({
                    host: host,
                    port: port,
                    path: path,
                    method: 'POST',
                    headers: {
                        'Content-Type': 'multipart/form-data; boundary=' + boundary,
                        'Content-Length': body.length
                    }
                }, function (res) {
                    var chunks = [];
                    res.on('data', function (c) { chunks.push(c); });
                    res.on('end', function () {
                        try {
                            var j = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                            resolve(j && (j.name || j.image || j.filename));
                        } catch (e) { resolve(null); }
                    });
                });
                req.on('error', function () { resolve(null); });
                req.write(body);
                req.end();
            } catch (e) { resolve(null); }
        });
    }

    // 提交工作流，返回 prompt_id
    // extraPngInfo（可选）：{workflow, prompt}。服务端从请求体的 extra_data.extra_pnginfo 读取；
    // 部分自定义节点（如 KJNodes WidgetToString）依赖 extra_pnginfo.workflow 解析节点，缺了会崩
    // ('NoneType' object is not subscriptable)
    function queuePrompt(server, workflow, clientId, extraPngInfo) {
        var payload = { prompt: workflow, client_id: clientId };
        if (extraPngInfo) payload.extra_data = { extra_pnginfo: extraPngInfo };
        return fetch(norm(server) + '/prompt', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        }).then(function (r) { return r.json(); })
          .then(function (j) {
              if (j && j.prompt_id) return j.prompt_id;
              return Promise.reject(JSON.stringify(j || '提交失败'));
          });
    }

    // 中断当前正在执行的 prompt（停止生成）
    function interrupt(server) {
        return fetch(norm(server) + '/interrupt', { method: 'POST' })
            .then(function (r) { return r.ok; });
    }

    // 从队列删除指定 prompt（若尚未开始执行）
    function deleteQueue(server, promptId) {
        return fetch(norm(server) + '/queue', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ delete: [promptId] })
        }).then(function (r) { return r.ok; });
    }

    // 轮询 /history/{id} 直到完成或失败
    // isCancelled（可选）：每次轮询前检查，返回 true 则以“已取消”结束等待
    function waitResult(server, promptId, onProgress, timeoutMs, isCancelled) {
        var url = norm(server) + '/history/' + encodeURIComponent(promptId);
        var start = Date.now();
        var limit = timeoutMs || 1200000; // 默认20分钟
        return new Promise(function (resolve, reject) {
            var timer = setInterval(function () {
                if (isCancelled && isCancelled()) {
                    clearInterval(timer);
                    reject('已取消');
                    return;
                }
                fetch(url).then(function (r) { return r.json(); }).then(function (h) {
                    var entry = h[promptId];
                    if (!entry) {
                        // 尚未出现在 history（还在执行中），也回调进度
                        onProgress && onProgress({ running: true });
                        return;
                    }
                    var status = entry.status || {};
                    if (status.completed || status.status_str === 'success') {
                        clearInterval(timer);
                        resolve(entry);
                    } else if (status.status_str === 'error' || status.completed === false) {
                        clearInterval(timer);
                        reject('ComfyUI 执行出错：' + JSON.stringify(status));
                    } else {
                        onProgress && onProgress(status);
                    }
                }).catch(function (e) { /* 瞬时失败忽略，继续轮询 */ });

                if (Date.now() - start > limit) {
                    clearInterval(timer);
                    reject('等待超时（' + (limit / 1000) + '秒）');
                }
            }, 900);
        });
    }

    // 从 history 收集输出图片/视频（返回数组 [{nodeId, base64, filename, type}]）
    function collectResults(server, entry, saveNodes) {
        var outputs = entry.outputs || {};
        var ids = [];
        var isVideoExt = function (fn) {
            return /\.(webm|mp4|mov|avi|mkv|webp|gif)$/i.test(fn || '');
        };
        if (saveNodes && saveNodes.length) {
            saveNodes.forEach(function (id) {
                var o = outputs[id];
                if (o && ((o.images && o.images.length) || (o.videos && o.videos.length))) ids.push(id);
            });
        }
        if (!ids.length) {
            ids = Object.keys(outputs).filter(function (id) {
                var o = outputs[id];
                return o && ((o.images && o.images.length) || (o.videos && o.videos.length));
            });
            if (ids.length > 1) {
                ids.sort(function (a, b) { return parseInt(a) - parseInt(b); });
                ids = [ids[ids.length - 1]];
            }
        }
        var jobs = [];
        ids.forEach(function (nodeId) {
            var o = outputs[nodeId];
            var items = [];
            if (o.images) items = items.concat(o.images);
            if (o.videos) items = items.concat(o.videos);
            items.forEach(function (img) {
                var vurl = norm(server) + '/view?filename=' + encodeURIComponent(img.filename) +
                    (img.subfolder ? '&subfolder=' + encodeURIComponent(img.subfolder) : '') +
                    '&type=' + (img.type || 'output');
                jobs.push(fetch(vurl).then(function (r) { return r.blob(); })
                    .then(function (blob) {
                        return new Promise(function (res) {
                            var fr = new FileReader();
                            fr.onload = function () {
                                res({ nodeId: nodeId, base64: String(fr.result).split(',')[1], filename: img.filename, type: isVideoExt(img.filename) ? 'video' : 'image' });
                            };
                            fr.onerror = function () { res(null); };
                            fr.readAsDataURL(blob);
                        });
                    }));
            });
        });
        return Promise.all(jobs).then(function (arr) { return arr.filter(Boolean); });
    }

    // 通过 WebSocket 跟踪生成进度（采样 progress / 执行节点 / 成功 / 失败）
    // 返回 Promise<{stop, onEvent}>：resolve 时 WS 已打开；3 秒内没连上则 resolve 兜底（stop 为空函数）
    function trackProgress(server, clientId, onEvent) {
        return new Promise(function (resolve) {
            var wsBase = String(server).replace(/^https?:\/\//, '');
            var done = false;
            var stop = function () {};
            try {
                var ws = new WebSocket('ws://' + wsBase + '/ws?clientId=' + encodeURIComponent(clientId));
                ws.onopen = function () {
                    if (done) return; done = true;
                    stop = function () { try { ws.close(); } catch (e) {} };
                    resolve({ stop: stop });
                };
                ws.onmessage = function (ev) {
                    // 处理二进制帧（采样器实时预览图像）
                    if (ev.data instanceof Blob || ev.data instanceof ArrayBuffer) {
                        if (onEvent) onEvent({ type: 'preview_image', data: { blob: ev.data, size: ev.data.size || ev.data.byteLength } });
                        return;
                    }
                    // 处理 JSON 消息（文本帧）
                    var msg;
                    try { msg = JSON.parse(ev.data); } catch (e) { return; }
                    if (msg && msg.type && onEvent) onEvent(msg);
                };
                ws.onerror = function () {};
                ws.onclose = function () {};
            } catch (e) {}
            // 3 秒兜底：WS 连不上也继续，用轮询时间推进进度
            setTimeout(function () {
                if (done) return; done = true;
                resolve({ stop: stop });
            }, 3000);
        });
    }

    // 拉取若干节点类型的输入定义（/object_info/<Type>），返回 {typeName: {order:[{name,isWidget,def,required}]}}
    // 用于转换器对 node.inputs 未列出 widget 的自定义节点做“schema 补齐”。带缓存，重复类型只拉一次。
    var _schemaCache = {};
    function fetchSchemas(server, types) {
        var base = norm(server);
        types = (types || []).filter(Boolean);
        if (!types.length) return Promise.resolve({});
        var missing = types.filter(function (t) { return !_schemaCache[base + '|' + t]; });
        if (!missing.length) return Promise.resolve(_schemasOf(base));
        var jobs = missing.map(function (t) {
            return fetch(base + '/object_info/' + encodeURIComponent(t))
                .then(function (r) { return r.ok ? r.json() : Promise.reject('HTTP ' + r.status); })
                .then(function (j) {
                    var node = j[t] || j[t.split('.')[0]] || null;
                    if (!node || !node.input) return null;
                    var order = [];
                    function add(specs, required) {
                        Object.keys(specs || {}).forEach(function (name) {
                            var v = specs[name];
                            var t0 = Array.isArray(v) ? v[0] : v;
                            var isWidget = Array.isArray(t0) ||
                                (typeof t0 === 'string' && /^(INT|FLOAT|STRING|BOOLEAN|COMBO)$/.test(t0));
                            var def;
                            if (Array.isArray(v) && v[1] && typeof v[1] === 'object' && 'default' in v[1]) def = v[1].default;
                            order.push({ name: name, isWidget: isWidget, def: def, required: required });
                        });
                    }
                    add(node.input.required, true);
                    add(node.input.optional, false);
                    return { order: order };
                }).catch(function () { return null; });
        });
        return Promise.all(jobs).then(function (arr) {
            missing.forEach(function (t, i) { if (arr[i]) _schemaCache[base + '|' + t] = arr[i]; });
            return _schemasOf(base);
        });
    }
    function _schemasOf(base) {
        var out = {};
        Object.keys(_schemaCache).forEach(function (k) {
            if (k.indexOf(base + '|') === 0) out[k.slice(base.length + 1)] = _schemaCache[k];
        });
        return out;
    }

    // 释放显存和内存（卸载所有模型）
    function freeMemory(server) {
        return fetch(norm(server) + '/free', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ unload_models: true, free_memory: true })
        }).then(function (r) { return r.ok; });
    }

    window.ComfyUI = {
        ping: ping,
        resolve: resolve,
        uploadImage: uploadImage,
        queuePrompt: queuePrompt,
        interrupt: interrupt,
        deleteQueue: deleteQueue,
        waitResult: waitResult,
        collectResults: collectResults,
        trackProgress: trackProgress,
        fetchSchemas: fetchSchemas,
        freeMemory: freeMemory
    };
})();
