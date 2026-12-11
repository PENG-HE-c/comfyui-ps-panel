// graph2api.js —— 把 ComfyUI 工作流 graph JSON 转成 API 格式（供 /prompt 使用）
// 同时分析：LoadImage / SaveImage 节点、主输出、喂给主输出的图片节点。
// 与 Python 版 graph_to_api.py 逻辑一致：链路引用一律输出 [node_id, slot]（aki 分支不认裸字符串）。
(function () {
    'use strict';

    var CONTROL = { randomize: 1, fixed: 1, increment: 1, decrement: 1 };
    var NUMERIC = { INT: 1, FLOAT: 1, BOOLEAN: 1 };

    // 解析被旁路(mode=4)/静音(mode=1)的节点。ComfyUI 界面里旁路节点不执行，连接直接穿过其输入；
    // 直接走 /prompt 时若把它们当活跃节点提交，会导致 ComfyUI 不执行采样链、几秒就“完成”无输出。
    // 做法：对每个旁路节点，把其输出链接重指到它的第一个输入来源；无源可透传时断开输出链；再删除该节点。
    function resolveBypass(graph) {
        if (!graph || !graph.nodes || !graph.links) return;
        var rebuild = function () {
            var m = {};
            graph.links.forEach(function (l) { m[l[0]] = l; });
            return m;
        };
        var linksById = rebuild();
        // 循环处理，直到没有旁路节点（可能有旁路链 157->160）
        while (true) {
            var bypassed = {};
            graph.nodes.forEach(function (n) {
                if (n.mode === 4 || n.mode === 1) bypassed[n.id] = n;
            });
            var ids = Object.keys(bypassed);
            if (!ids.length) break;
            ids.forEach(function (id) {
                var n = bypassed[id];
                var src = null;
                (n.inputs || []).forEach(function (inp) {
                    if (src) return;
                    if (inp.link != null) {
                        var lk = linksById[inp.link];
                        if (lk) src = [lk[1], lk[2]];
                    }
                });
                // 输出链：有源则重指到输入来源，无源则保持原源（之后会随节点删除而被过滤）
                (n.outputs || []).forEach(function (out) {
                    (out.links || []).forEach(function (linkId) {
                        var lk = linksById[linkId];
                        if (lk && src) { lk[1] = src[0]; lk[2] = src[1]; }
                    });
                });
            });
            // 删除旁路节点及其相关链接
            graph.nodes = graph.nodes.filter(function (n) { return !(n.mode === 4 || n.mode === 1); });
            graph.links = graph.links.filter(function (l) {
                return !bypassed[l[1]] && !bypassed[l[3]];
            });
            linksById = rebuild();
        }
    }

    // 解析 ComfyUI 前端的 GetNode/SetNode 模板占位节点（如 KJNodes 的 Get/Set 配对）。
    // GetNode/SetNode 只在 ComfyUI UI 运行时由前端解析，直接走 /prompt 会被当作不存在的 class_type。
    // 语义：GetNode 输出 = 同名 SetNode 输入的真实来源。做法：
    //  1) 建表 name -> SetNode 输入链接的真实来源 [srcNodeId, srcSlot]；
    //  2) 把每个 GetNode/SetNode 的输出链接源重指到该真实来源；
    //  3) 移除所有 GetNode/SetNode 节点及其入链/孤儿链。
    function resolveGetSet(graph) {        if (!graph || !graph.nodes || !graph.links) return;
        var linksById = {};
        graph.links.forEach(function (l) { linksById[l[0]] = l; });
        var setSrc = {};
        graph.nodes.forEach(function (n) {
            if (n.type === 'SetNode') {
                var name = (n.widgets_values || [])[0];
                var inp = (n.inputs || [])[0];
                if (inp && inp.link != null) {
                    var lk = linksById[inp.link];
                    if (lk) setSrc[name] = [lk[1], lk[2]];
                }
            }
        });
        var placeholder = {};
        graph.nodes.forEach(function (n) {
            if (n.type !== 'GetNode' && n.type !== 'SetNode') return;
            placeholder[n.id] = 1;
            var name = (n.widgets_values || [])[0];
            var src;
            if (n.type === 'SetNode') {            // SetNode 是透传：输出 = 自身输入来源
                var inp = (n.inputs || [])[0];
                if (inp && inp.link != null) { var lk = linksById[inp.link]; if (lk) src = [lk[1], lk[2]]; }
            } else {
                src = setSrc[name];                // GetNode 输出 = 同名 SetNode 的输入来源
            }
            if (src) {
                (n.outputs || []).forEach(function (out) {
                    (out.links || []).forEach(function (linkId) {
                        var lk = linksById[linkId];
                        if (lk) { lk[1] = src[0]; lk[2] = src[1]; }
                    });
                });
            }
        });
        // 兜底：遍历所有链接，把来源是 GetNode/SetNode 的链接重指（处理 resolveBypass 重指后 outputs.links 未同步的情况）
        graph.links.forEach(function (l) {
            if (placeholder[l[1]]) {
                var srcNode = graph.nodes.filter(function (n) { return String(n.id) === String(l[1]); })[0];
                if (srcNode) {
                    var name = (srcNode.widgets_values || [])[0];
                    var src = srcNode.type === 'SetNode' ? (function () {
                        var inp = (srcNode.inputs || [])[0];
                        if (inp && inp.link != null) { var lk2 = linksById[inp.link]; if (lk2) return [lk2[1], lk2[2]]; }
                        return null;
                    })() : setSrc[name];
                    if (src) { l[1] = src[0]; l[2] = src[1]; }
                }
            }
        });
        graph.nodes = graph.nodes.filter(function (n) { return !placeholder[n.id]; });
        graph.links = graph.links.filter(function (l) { return !placeholder[l[1]] && !placeholder[l[3]]; });
    }

    // 转换 graph -> {api, loadNodes, saveNodes, nodes, linksById}
    // schemas（可选）：{typeName: {order:[{name,isWidget,def,required}]}}，来自后端 /object_info。
    // 仅当 node.inputs 完全没有列出 widget 输入（如 ResolutionMaster、纯加载器等自定义节点）时，
    // 用 schema 把 widgets_values 按位补齐到全部 widget 参数，缺失项用默认值填充，避免 ComfyUI 报
    // “Required input is missing: xxx”。
    function convert(graph, schemas) {
        if (!graph || !graph.nodes || !graph.links) throw new Error('工作流数据格式无效（缺少 nodes/links）');
        resolveBypass(graph);              // 先过滤旁路/静音节点
        resolveGetSet(graph);               // 再解析 GetNode/SetNode 占位节点，再转 API
        var nodes = graph.nodes || [];
        var linksById = {};
        (graph.links || []).forEach(function (l) { linksById[l[0]] = l; });

        // ComfyUI 前端专用的虚拟节点：不会被执行端识别（提交会报 missing_node_type）。
        // PrimitiveNode 提供字面值，Reroute 只是转发，Note/MarkdownNote 仅注释。
        var nodeById = {};
        nodes.forEach(function (n) { nodeById[String(n.id)] = n; });
        var VIRTUAL_RE = /^(PrimitiveNode|Reroute|Note|MarkdownNote|Comment)$/i;
        function isVirtualNode(n) { return !!(n && VIRTUAL_RE.test(n.type || '')); }
        function virtualValue(nodeId, depth) {
            if (depth > 20) return null;
            var vn = nodeById[String(nodeId)];
            if (!vn || !isVirtualNode(vn)) return null;
            if (vn.type === 'PrimitiveNode') {
                var pv = (vn.widgets_values || []);
                return pv.length ? { value: pv[0] } : null;
            }
            if (vn.type === 'Reroute') {
                var rin = (vn.inputs || [])[0];
                if (!rin || rin.link == null) return null;
                var rlk = linksById[rin.link];
                if (!rlk) return null;
                var inner = virtualValue(rlk[1], depth + 1);
                if (inner) return inner;
                return { link: [String(rlk[1]), rlk[2]] };
            }
            return null;
        }
        // 把“来源是虚拟节点”的输入解析成字面值/真实来源
        function resolveInputValue(link) {
            var vv = virtualValue(link[1], 0);
            if (vv && vv.value !== undefined) {
                return Array.isArray(vv.value) ? JSON.stringify(vv.value) : vv.value;
            }
            if (vv && vv.link) return vv.link;
            return [String(link[1]), link[2]];
        }

        var api = {};
        var loadNodes = [], saveNodes = [], videoLoadNodes = [], resolutionNodes = [], painterNodes = [];

        nodes.forEach(function (n) {
            if (isVirtualNode(n)) return;   // 前端虚拟节点不进 API
            var key = String(n.id);
            api[key] = { class_type: n.type, inputs: {} };
            var wvals = n.widgets_values || [];
            var wi = 0, prev = null, emittedWidget = false;
            (n.inputs || []).forEach(function (inp) {
                var name = inp.name;
                var itype = inp.type;
                if (inp.link != null) {
                    var link = linksById[inp.link];
                    if (link) api[key].inputs[name] = resolveInputValue(link);
                    // 已接线的 widget 输入仍占据 widgets_values 的一个槽位，必须同步推进 wi，
                    // 否则后续 widget 值全部错位（如 Image Saver 的 quality/counter）
                    if (inp.widget) { wi++; emittedWidget = true; }
                    return;
                }
                if (!inp.widget) return;              // 未接线且无 widget 标记 -> 预留口，跳过
                if (itype === 'IMAGEUPLOAD') return;  // 伪输入不是 API 参数，也不占槽位
                emittedWidget = true;
                // 跳过控制字(随机/固定…)与空占位符(null)：已接线 widget(如 seed)会在
                // widgets_values 里留 null 槽位，若把它当值赋给下一个 widget 会导致全部错位
                while (wi < wvals.length &&
                       (wvals[wi] === null || wvals[wi] === undefined ||
                        (CONTROL[wvals[wi]] && NUMERIC[prev]))) wi++;
                if (wi < wvals.length && wvals[wi] !== null && wvals[wi] !== undefined) {
                    var wv = wvals[wi];
                    // 跳过 socketless 内部状态输入（如 last_incoming）：画布内部状态，不应提交 API
                    if (name === 'last_incoming') {
                        wi++;
                    } else {
                        // BOUNDING_BOXES 等画布 widget：数组值会被 ComfyUI API 误认为 link [node_id,slot]，
                        // 必须序列化为 JSON 字符串才能通过校验
                        if (Array.isArray(wv)) {
                            api[key].inputs[name] = JSON.stringify(wv);
                        } else {
                            api[key].inputs[name] = wv;
                        }
                        wi++;
                        if (NUMERIC[itype]) prev = itype;
                    }
                }
            });

            // —— schema 补齐：node.inputs 没列出任何 widget（如 ResolutionMaster）时，
            //    按后端定义把剩余 widget 参数全部补上 ——
            if (!emittedWidget && schemas && schemas[n.type] && schemas[n.type].order) {
                var connByName = {};
                (n.inputs || []).forEach(function (inp) { if (inp.name) connByName[inp.name] = inp; });
                var wi2 = 0;
                schemas[n.type].order.forEach(function (si) {
                    var sname = si.name;
                    if (api[key].inputs[sname] !== undefined) return; // 已被 node.inputs 以连接形式写入
                    var conn = connByName[sname];
                    if (conn && conn.link != null) {
                        var lk = linksById[conn.link];
                        if (lk) api[key].inputs[sname] = resolveInputValue(lk);
                        if (si.isWidget) wi2++;
                        return;
                    }
                    if (si.isWidget) {
                        var val = (wi2 < wvals.length) ? wvals[wi2] : si.def;
                        if (val !== undefined) api[key].inputs[sname] = val;
                        wi2++;
                    }
                    // 非 widget 且未接线：跳过（连接槽由工作流设计决定）
                });
            }

            // 图片加载节点（标准 LoadImage 及 LoadImageGoohai 等自定义加载器）；遮罩加载器不算
            if (/LoadImage|ImageLoad|Load.*Image|Image.*Load/i.test(n.type || '') &&
                !/LoadImageMask|ImageMask|MaskLoad/i.test(n.type || '')) loadNodes.push(key);
            // Painter 节点也作为图片输入节点（实时绘画工作流）
            if (n.type === 'Painter') loadNodes.push(key);
            if (n.type === 'SaveImage') saveNodes.push(key);
            // 视频加载节点
            if (/LoadVideo|VHS_LoadVideo|VideoLoad/i.test(n.type || '')) videoLoadNodes.push(key);
            // 分辨率选择器节点
            if (/^ResolutionSelector$|MiniMaxH3.*Resolution|Video.*Resolution/i.test(n.type || '')) resolutionNodes.push(key);
            // 画布/绘图画笔节点
            if (/PainterNode|Painter|Canvas|画布/i.test(n.type || '')) painterNodes.push(key);
        });

        // 可达性过滤：只保留从“输出节点”反向能走到的节点。
        // ComfyUI 前端转 API 时只提交执行图里的节点；孤儿节点（如未安装的自定义节点、Label 注释）
        // 若留在 prompt 里会报 missing_node_type。输出节点 = 产生可见结果的节点。
        var OUTPUT_RE = /Preview|Save|Saver|Image Comparer|Compare|VHS_VideoCombine|Show/i;
        var reachable = {};
        var queue = [];
        Object.keys(api).forEach(function (id) {
            if (OUTPUT_RE.test(api[id].class_type || '')) { reachable[id] = 1; queue.push(id); }
        });
        while (queue.length) {
            var cur = queue.shift();
            var ins = api[cur].inputs || {};
            Object.keys(ins).forEach(function (k) {
                var v = ins[k];
                if (Array.isArray(v)) {
                    var srcId = String(v[0]);
                    if (api[srcId] && !reachable[srcId]) { reachable[srcId] = 1; queue.push(srcId); }
                }
            });
        }
        // 只保留可达节点
        Object.keys(api).forEach(function (id) {
            if (!reachable[id]) delete api[id];
        });

        // 清理引用已删除节点的连接（避免 ComfyUI 报 KeyError）
        Object.keys(api).forEach(function (id) {
            var ins = api[id].inputs || {};
            Object.keys(ins).forEach(function (k) {
                var v = ins[k];
                if (Array.isArray(v) && v.length >= 1) {
                    var srcId = String(v[0]);
                    if (!api[srcId]) delete ins[k];
                }
            });
        });

        return { api: api, loadNodes: loadNodes, saveNodes: saveNodes, videoLoadNodes: videoLoadNodes, resolutionNodes: resolutionNodes, painterNodes: painterNodes, nodes: nodes, linksById: linksById };
    }

    // 主输出 = order 最大的“保存类”节点（SaveImage / Image Saver / SaveAnimated…）；
    // 如果没有保存类节点，回退到 PreviewImage 节点（实时绘画工作流）
    function primarySave(ctx) {
        var best = null, bestOrder = -1;
        var fallback = null, fallbackOrder = -1;
        (ctx.nodes || []).forEach(function (n) {
            var t = n.type || '';
            var o = n.order || 0;
            // 优先保存类节点
            if (/Save|Saver/i.test(t)) {
                if (o > bestOrder) { bestOrder = o; best = String(n.id); }
            }
            // 回退：PreviewImage 节点
            if (t === 'PreviewImage') {
                if (o > fallbackOrder) { fallbackOrder = o; fallback = String(n.id); }
            }
        });
        return best || fallback;
    }

    // 从主输出反向回溯，找出喂给它的 LoadImage 节点（即“PS选区应替换的图片”）
    function imageSourcesOf(ctx, primaryId) {
        if (!primaryId) return [];
        var links = ctx.linksById;
        var seen = {}, frontier = [primaryId], srcs = [];
        while (frontier.length) {
            var id = frontier.shift();
            if (seen[id]) continue;
            seen[id] = 1;
            var node = (ctx.nodes || []).filter(function (x) { return String(x.id) === id; })[0];
            if (!node) continue;
            (node.inputs || []).forEach(function (inp) {
                if (inp.link != null) {
                    var link = links[inp.link];
                    if (link) { var s = String(link[1]); if (!seen[s]) frontier.push(s); }
                }
            });
            if (/LoadImage|ImageLoad|Load.*Image|Image.*Load/i.test(node.type || '') &&
                !/LoadImageMask|ImageMask|MaskLoad/i.test(node.type || '')) srcs.push(id);
        }
        return srcs;
    }

    // 每次提交前随机化所有采样器的种子，强制 ComfyUI 真正重新生成。
    // 否则：相同选区图片 + 相同种子会命中 ComfyUI 节点缓存，整段工作流几秒就“完成”，
    // 但采样器根本没跑，结果不是重新生成的。
    // 返回被随机化的采样器/种子节点个数。
    function randomizeSeeds(wf) {
        var changed = 0;
        Object.keys(wf || {}).forEach(function (id) {
            var n = wf[id];
            var t = (n && n.class_type) || '';
            if (!/Sampler/i.test(t)) return;
            var ins = n.inputs || {};
            if (!('seed' in ins)) return;
            var v = ins.seed;
            if (!Array.isArray(v) && typeof v === 'number') {
                ins.seed = Math.floor(Math.random() * 1e9); changed++;
                return;
            }
            // seed 是链接（来自 CR Seed / Seed 等种子节点）：改源头节点的 seed 数值 widget
            if (Array.isArray(v)) {
                var srcId = String(v[0]);
                var src = wf[srcId];
                if (src && src.inputs) {
                    ['seed', 'noise_seed'].forEach(function (k) {
                        var sv = src.inputs[k];
                        if (!Array.isArray(sv) && typeof sv === 'number') {
                            src.inputs[k] = Math.floor(Math.random() * 1e9); changed++;
                        }
                    });
                }
            }
        });
        return changed;
    }

    // 是否是“文本输入节点”（用户实际输入提示词的地方，如 Text Multiline / ArgosTranslateTextNode 文本翻译），
    // 而非 CLIPTextEncode 编码节点
    function isTextInputNode(type) {
        var t = type || '';
        if (t === 'CLIPTextEncode') return false;
        // 排除转换/保存/加载等非“文本输入”节点（如 WidgetToString、ShowText、各类 Loader/Saver）
        if (/Widget|ShowText|Saver|Loader|ToString|Markdown|Note/i.test(t)) return false;
        return /ArgosTranslateTextNode|Argos|Multiline|文本|提示词|Prompt|^String$|String Input|Text Input|LayoutPrompt|^CR Text$|^CRText$|MiniMaxH3ReferenceToVideo|MiniMaxH3ImageToVideo|MiniMaxH3TurboSampler/i.test(t);
    }

    // 工作流里所有可写入提示词的节点 id：优先返回"文本输入节点"（Text Multiline / ArgosTranslate 等），
    // 再返回 CLIPTextEncode 编码节点。auto 模式下自动选第一个（即文本输入节点）。
    function listPromptNodes(ctx) {
        var texts = [], clips = [], minimax = [];
        // 排除特定节点ID（不是真正的提示词输入节点）
        var excludedIds = ['292', '42'];
        (ctx.nodes || []).forEach(function (n) {
            if (excludedIds.indexOf(String(n.id)) >= 0) return;
            if (n.type === 'MiniMaxH3ReferenceToVideo' || n.type === 'MiniMaxH3TurboSampler' || n.type === 'MiniMaxH3ImageToVideo') {
                minimax.push(String(n.id));
            } else if (isTextInputNode(n.type)) {
                texts.push(String(n.id));
            } else if (n.type === 'CLIPTextEncode') {
                clips.push(String(n.id));
            }
        });
        // 如果有 MiniMaxH3 节点，只返回它（它的 prompt 字段是真正的提示词输入）
        if (minimax.length) return minimax;
        return texts.concat(clips);
    }

    // 从主输出反向回溯，找出可写入提示词的节点：
    // 优先返回“文本输入节点”（Text Multiline 等，用户在界面输入提示词的地方），
    // 没有才退回 CLIPTextEncode 编码节点。
    function promptSourcesOf(ctx, primaryId) {
        if (!primaryId) return [];
        var links = ctx.linksById;
        var seen = {}, frontier = [primaryId], texts = [], clips = [], minimax = [];
        // 排除特定节点ID（不是真正的提示词输入节点）
        var excludedIds = ['292', '42'];
        while (frontier.length) {
            var id = frontier.shift();
            if (seen[id]) continue;
            seen[id] = 1;
            var node = (ctx.nodes || []).filter(function (x) { return String(x.id) === id; })[0];
            if (!node) continue;
            if (excludedIds.indexOf(String(node.id)) >= 0) continue;
            (node.inputs || []).forEach(function (inp) {
                if (inp.link != null) {
                    var link = links[inp.link];
                    if (link) { var s = String(link[1]); if (!seen[s]) frontier.push(s); }
                }
            });
            if (node.type === 'MiniMaxH3ReferenceToVideo' || node.type === 'MiniMaxH3TurboSampler' || node.type === 'MiniMaxH3ImageToVideo') {
                minimax.push(id);
            } else if (node.type === 'CLIPTextEncode') {
                clips.push(id);
            } else if (isTextInputNode(node.type)) {
                texts.push(id);
            }
        }
        // 如果有 MiniMaxH3 节点，只返回它（它的 prompt 字段是真正的提示词输入）
        if (minimax.length) return minimax;
        return texts.length ? texts : clips;
    }

    window.Graph2API = {
        convert: convert,
        primarySave: primarySave,
        imageSourcesOf: imageSourcesOf,
        listPromptNodes: listPromptNodes,
        promptSourcesOf: promptSourcesOf,
        randomizeSeeds: randomizeSeeds
    };
})();
