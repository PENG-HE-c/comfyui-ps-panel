// main.js —— ComfyUI-PS-Bridge 面板逻辑
(function () {
    'use strict';

    var $ = function (id) { return document.getElementById(id); };
    var state = { uiTab: 'workflow', wfNameByTab: { workflow: null, livepaint: null }, wfDir: '', wfName: null, ctx: null, promptId: null, cancelling: false, lastPreview: null, resolutionNode: null, apiAbortController: null, imgResizeNodeByTab: { workflow: null, livepaint: null }, genBatchTargets: [], genBatchWf: null, batch: { enabled: false, files: [] } };

    // ---------- 诊断日志：%APPDATA%\comfyui-ps-panel\diag.log（只在面板里才会出现的问题靠它定位） ----------
    var DIAG_FILE = '';
    try { DIAG_FILE = require('path').join(process.env.APPDATA || '', 'comfyui-ps-panel', 'diag.log'); } catch (e) {}
    function diag(msg) {
        try {
            if (window.__diagDisabled || !DIAG_FILE) return;
            var fs = require('fs');
            var dir = require('path').dirname(DIAG_FILE);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            try { if (fs.statSync(DIAG_FILE).size > 262144) fs.unlinkSync(DIAG_FILE); } catch (e) {}
            fs.appendFileSync(DIAG_FILE, new Date().toISOString().slice(11, 23) + ' ' + msg + '\r\n');
        } catch (e) {}
    }
    try { window.onerror = function (m, f, l) { diag('ERR ' + m + ' @' + (f || '?') + ':' + (l || '?')); }; } catch (e) {}

    // ---------- 全部 localStorage 设置落盘（主题、字体、目录、记忆项等重启/清理后不丢） ----------
    // CEP 的 localStorage 存在缓存目录，清理软件/重启后会清空；这里用 %APPDATA%\comfyui-ps-panel\prefs.json 做权威副本：
    // 启动时把磁盘值灌回 localStorage，之后每次写入都同步（250ms 合并）落盘。
    (function () {
        var cache = {};
        try {
            var disk = (window.PS && window.PS.kvLoad) ? window.PS.kvLoad() : null;
            if (disk && typeof disk === 'object') cache = disk;
        } catch (e) { cache = {}; }
        // 磁盘为准：把上次的值灌回 localStorage（后续所有读取照旧走 localStorage）
        try {
            Object.keys(cache).forEach(function (k) {
                if (typeof cache[k] === 'string') localStorage.setItem(k, cache[k]);
            });
        } catch (e0) {}

        // 升级兼容：把当前 localStorage 里已有、磁盘还没有的设置补写进磁盘，
        // 避免“刚升级完还没改过设置，清理一次就丢”
        try {
            var seeded = false;
            for (var i = 0; i < localStorage.length; i++) {
                var lk = localStorage.key(i);
                if (!lk) continue;
                var lv = localStorage.getItem(lk);
                if (lv !== null && lv !== undefined && cache[lk] === undefined) {
                    cache[lk] = lv;
                    seeded = true;
                }
            }
            if (seeded && window.PS && window.PS.kvSave) window.PS.kvSave(cache);
        } catch (eSeed) {}

        var dirty = {}, timer = null;
        var persistDisabled = false;
        function doFlush() {
            if (timer) { clearTimeout(timer); timer = null; }
            if (persistDisabled) { dirty = {}; return; }
            var keys = Object.keys(dirty);
            dirty = {};
            keys.forEach(function (k) {
                var v = null;
                try { v = localStorage.getItem(k); } catch (e) {}
                if (v === null) delete cache[k]; else cache[k] = v;
            });
            try { if (window.PS && window.PS.kvSave) window.PS.kvSave(cache); } catch (e) {}
        }
        function schedule(k) {
            if (persistDisabled) return;
            dirty[String(k)] = 1;
            if (timer) return;
            timer = setTimeout(function () { timer = null; doFlush(); }, 250);
        }
        // 供关键设置（主题/字体等）立即落盘
        window.__prefsFlush = function (extraKeys) {
            if (persistDisabled) return;
            if (extraKeys && extraKeys.forEach) extraKeys.forEach(function (k) { dirty[k] = 1; });
            doFlush();
        };
        // 完整卸载前停止落盘，避免删除目录后又被页面写回 prefs.json
        window.__prefsDisable = function () {
            persistDisabled = true;
            dirty = {};
            if (timer) { clearTimeout(timer); timer = null; }
        };
        // 拦截所有 localStorage 写入/删除，自动镜像到磁盘
        try {
            var proto = Storage.prototype;
            var origSet = proto.setItem;
            var origRemove = proto.removeItem;
            proto.setItem = function (key, val) {
                origSet.call(this, key, val);
                try { if (this === window.localStorage) schedule(key); } catch (e) {}
            };
            proto.removeItem = function (key) {
                origRemove.call(this, key);
                try { if (this === window.localStorage) schedule(key); } catch (e) {}
            };
        } catch (ePatch) {}
        // 关面板/切后台时立刻落盘
        window.addEventListener('beforeunload', function () { doFlush(); });
        document.addEventListener('visibilitychange', function () { if (document.hidden) doFlush(); });
    })();

    // 当前主题颜色（全局，供动态生成元素使用）
    var currentThemeColors = {
        bg: '#1e1e24',
        panel: '#282833',
        border: '#3a3a48',
        text: '#c9c9d6',
        textDim: '#888888',
        logBg: '#1a1a20'
    };

    // ---------- 锁定按钮颜色（激活按钮 / 选中选项高亮色） ----------
    var LOCK_COLOR_KEY = 'comfyui-lock-color';
    var LOCK_COLOR_DEFAULT = '#4a7dff';
    var lockColorCurrent = LOCK_COLOR_DEFAULT;
    function parseHex6Strict(v) {
        var s = String(v || '').trim().toLowerCase();
        if (s && s.charAt(0) !== '#') s = '#' + s;
        if (/^#[0-9a-f]{6}$/.test(s)) return s;
        return '';
    }
    function parseHex6Flexible(v) {
        var s = String(v || '').trim().toLowerCase();
        if (s && s.charAt(0) !== '#') s = '#' + s;
        if (/^#[0-9a-f]{3}$/.test(s)) {
            s = '#' + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2) + s.charAt(3) + s.charAt(3);
        }
        if (/^#[0-9a-f]{6}$/.test(s)) return s;
        return '';
    }
    function bindHexColorInput(hexEl, colorEl, onChange) {
        if (!hexEl || !colorEl) return;
        function syncFromColor() { hexEl.value = String(colorEl.value || '').toUpperCase(); }
        hexEl.value = String(colorEl.value || '').toUpperCase();
        function applyHex(allowShort) {
            var v = allowShort ? parseHex6Flexible(hexEl.value) : parseHex6Strict(hexEl.value);
            if (v) {
                colorEl.value = v;
                if (allowShort) hexEl.value = v.toUpperCase();
                if (typeof onChange === 'function') onChange();
                return true;
            }
            if (allowShort) syncFromColor();
            return false;
        }
        hexEl.addEventListener('input', function () { applyHex(false); });
        hexEl.addEventListener('change', function () { applyHex(true); });
        hexEl.addEventListener('blur', function () { applyHex(true); });
        hexEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); applyHex(true); hexEl.blur(); }
        });
    }
    function normalizeLockColor(v) {
        return parseHex6Flexible(v);
    }
    function lockColor() { return lockColorCurrent || LOCK_COLOR_DEFAULT; }
    function lockColorSoft(alpha) {
        var hex = lockColor();
        var n = parseInt(hex.slice(1), 16);
        if (isNaN(n)) return 'rgba(74, 125, 255, ' + alpha + ')';
        var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
    }
    function refreshLockColorVars() {
        try {
            document.documentElement.style.setProperty('--lock-color', lockColor());
            document.documentElement.style.setProperty('--lock-color-soft', lockColorSoft(0.22));
        } catch (e) {}
    }
    try {
        var savedLockColor = normalizeLockColor(localStorage.getItem(LOCK_COLOR_KEY));
        if (savedLockColor) lockColorCurrent = savedLockColor;
        refreshLockColorVars();
    } catch (eLockInit) {}

    // ---------- 图像缩放宽高（本地工作流 / 实时绘画 两套输入框联动） ----------
    // “默认像素”：按标签页分别锁定，锁定后运行任务时忽略工作流中的 ImageResize 节点
    var resizeLocked = { workflow: false, livepaint: false };
    // 批量任务「默认像素」：锁定后批量运行忽略工作流中的 ImageResize 节点
    var batchResizeDefault = false;
    // “等比缩放”：按标签页分别锁定宽高比，ratioVal 记录宽/高比值
    var ratioLock = { workflow: true, livepaint: true, batch: true };
    var ratioVal = { workflow: 1, livepaint: 1, batch: 1 };

    // 当前标签页：以“此刻实际显示的面板”为第一优先（#tab-livepaint / #tab-workflow），
    // 其次才用点击标签页时记录的 uiTab，最后回落按钮 active 状态。
    // 用户看到哪个页面，就只用哪个页面的图像缩放设置
    function activeTabName() {
        var livePanel = document.getElementById('tab-livepaint');
        var wfPanel = document.getElementById('tab-workflow');
        var liveVisible = !!(livePanel && livePanel.style.display !== 'none');
        var wfVisible = !!(wfPanel && wfPanel.style.display !== 'none');
        if (liveVisible && !wfVisible) return 'livepaint';
        if (wfVisible && !liveVisible) return 'workflow';
        if (state.uiTab === 'livepaint' || state.uiTab === 'workflow') return state.uiTab;
        var el = document.querySelector('.tab-btn.active');
        return el ? (el.dataset.tab || 'workflow') : 'workflow';
    }
    // 图像缩放宽高输入框是否正在编辑（有光标待输入）时，暂停画布尺寸回填
    function resizeInputFocused(tab) {
        var ae = document.activeElement;
        if (!ae) return false;
        var ids = (tab === 'livepaint')
            ? ['liveImgResizeWidth', 'liveImgResizeHeight']
            : ['imgResizeWidth', 'imgResizeHeight', 'liveImgResizeWidth', 'liveImgResizeHeight'];
        for (var i = 0; i < ids.length; i++) {
            if (ae === $(ids[i])) return true;
        }
        return false;
    }

    // 图像缩放宽高：本地工作流与实时绘画各自独立，只写指定标签页（默认当前标签页）
    function setResizeSize(w, h, tab) {
        var t = tab || activeTabName();
        if (resizeInputFocused(t)) return;   // 用户正在输入时不覆盖
        if (resizeIsLocked(t)) return;        // 锁定“默认像素”时不再改写数字
        var wEl = (t === 'livepaint') ? $('liveImgResizeWidth') : $('imgResizeWidth');
        var hEl = (t === 'livepaint') ? $('liveImgResizeHeight') : $('imgResizeHeight');
        if (wEl) wEl.value = w;
        if (hEl) hEl.value = h;
        // 等比锁定下：以新写入的宽高刷新基准比值
        if (ratioLock[t] && w > 0 && h > 0) ratioVal[t] = w / h;
    }
    // 应用“默认像素”按钮与输入框的锁定外观
    function applyResizeLockUI(tab) {
        var isLive = (tab === 'livepaint');
        var locked = !!resizeLocked[tab];
        var inputs = isLive
            ? [$('liveImgResizeWidth'), $('liveImgResizeHeight')]
            : [$('imgResizeWidth'), $('imgResizeHeight')];
        inputs.forEach(function (el) {
            if (!el) return;
            el.readOnly = locked;
            if (locked) {
                el.style.setProperty('color', currentThemeColors.textDim, 'important');
                el.style.setProperty('cursor', 'not-allowed', 'important');
            } else {
                el.style.removeProperty('color');
                el.style.removeProperty('cursor');
            }
        });
        var btn = isLive ? $('btnLiveImgResizeDefault') : $('btnImgResizeDefault');
        if (btn) {
            // 按钮自身记录锁定状态，运行逻辑只认这个，保证“看到的状态”和“运行时的行为”永远一致
            btn.setAttribute('data-locked', locked ? '1' : '0');
            if (locked) {
                btn.style.setProperty('background', lockColor(), 'important');
                btn.style.setProperty('color', '#ffffff', 'important');
                btn.style.setProperty('border-color', lockColor(), 'important');
                btn.title = '已启用：运行任务时图像缩放节点不参与运算（连线直通原图），宽高已锁定（再次点击恢复）';
            } else {
                btn.style.removeProperty('background');
                btn.style.removeProperty('color');
                btn.style.removeProperty('border-color');
                btn.title = '启用后运行任务将旁路工作流中的图像缩放节点，使其不参与运算，宽高锁定';
            }
        }
    }
    function refreshResizeLockUI() {
        applyResizeLockUI('workflow');
        applyResizeLockUI('livepaint');
    }
    // 是否启用“默认像素”：以对应标签页按钮上的 data-locked 为准（每个标签页各自独立）
    function resizeIsLocked(tab) {
        var btn = (tab === 'livepaint') ? $('btnLiveImgResizeDefault') : $('btnImgResizeDefault');
        if (btn && btn.getAttribute('data-locked') !== null) {
            return btn.getAttribute('data-locked') === '1';
        }
        return !!resizeLocked[tab];
    }
    function toggleResizeDefault(tab) {
        resizeLocked[tab] = !resizeLocked[tab];
        applyResizeLockUI(tab);
        var name = (tab === 'livepaint') ? '实时绘画' : '工作流';
        if (resizeLocked[tab]) {
            log('→ ' + name + '：已启用默认像素，图像缩放节点将不参与运算', 'info');
        } else {
            log('→ ' + name + '：已恢复按画布尺寸缩放', 'info');
            // 解锁后重新拉取 PS 当前文档尺寸回填（只回填当前标签页自己的输入框）
            psCmd('doc_size').then(function (s) {
                var size = parseDocSize(s);
                if (size) setResizeSize(size.w, size.h, tab);
            }).catch(function () {});
        }
    }
    // 批量任务「默认像素」状态：以按钮上的 data-locked 为准，保证所见即所行
    function batchResizeIsLocked() {
        var btn = $('btnBatchResizeDefault');
        if (btn && btn.getAttribute('data-locked') !== null) {
            return btn.getAttribute('data-locked') === '1';
        }
        return batchResizeDefault;
    }
    function applyBatchDefaultUI() {
        var locked = !!batchResizeDefault;
        var btn = $('btnBatchResizeDefault');
        if (btn) {
            btn.setAttribute('data-locked', locked ? '1' : '0');
            if (locked) {
                btn.style.setProperty('background', lockColor(), 'important');
                btn.style.setProperty('color', '#ffffff', 'important');
                btn.style.setProperty('border-color', lockColor(), 'important');
                btn.title = '已启用：批量任务图像缩放节点不参与运算（连线直通原图），宽高已锁定（再次点击恢复）';
            } else {
                btn.style.removeProperty('background');
                btn.style.removeProperty('color');
                btn.style.removeProperty('border-color');
                btn.title = '启用后批量任务将旁路工作流中的图像缩放节点，使其不参与运算，宽高锁定';
            }
        }
        [['batchOutWidth'], ['batchOutHeight']].forEach(function (id) {
            var el = $(id[0]);
            if (!el) return;
            el.readOnly = locked;
            if (locked) {
                el.style.setProperty('color', currentThemeColors.textDim, 'important');
                el.style.setProperty('cursor', 'not-allowed', 'important');
            } else {
                el.style.removeProperty('color');
                el.style.removeProperty('cursor');
            }
        });
    }
    function toggleBatchResizeDefault() {
        batchResizeDefault = !batchResizeDefault;
        applyBatchDefaultUI();
        if (batchResizeDefault) {
            log('→ 批量任务：已启用默认像素，图像缩放节点将不参与运算', 'info');
        } else {
            log('→ 批量任务：已恢复按批量输出分辨率缩放', 'info');
        }
    }
    function getResizeSize() {
        var tab = activeTabName();
        var wEl = (tab === 'livepaint') ? $('liveImgResizeWidth') : $('imgResizeWidth');
        var hEl = (tab === 'livepaint') ? $('liveImgResizeHeight') : $('imgResizeHeight');
        if (!wEl) wEl = $('imgResizeWidth');
        if (!hEl) hEl = $('imgResizeHeight');
        return {
            w: parseInt(wEl && wEl.value, 10) || 0,
            h: parseInt(hEl && hEl.value, 10) || 0
        };
    }
    // ---------- 等比缩放锁定 ----------
    function ratioInputIds(tab) {
        if (tab === 'livepaint') return { w: 'liveImgResizeWidth', h: 'liveImgResizeHeight', btn: 'btnLiveImgResizeLock' };
        if (tab === 'batch') return { w: 'batchOutWidth', h: 'batchOutHeight', btn: 'btnBatchResizeLock' };
        return { w: 'imgResizeWidth', h: 'imgResizeHeight', btn: 'btnImgResizeLock' };
    }
    function readRatioWH(tab) {
        var ids = ratioInputIds(tab);
        var w = parseInt($(ids.w) && $(ids.w).value, 10) || 0;
        var h = parseInt($(ids.h) && $(ids.h).value, 10) || 0;
        return { w: w, h: h };
    }
    function applyRatioLockUI(tab) {
        var ids = ratioInputIds(tab);
        var btn = $(ids.btn);
        if (!btn) return;
        var on = !!ratioLock[tab];
        btn.setAttribute('data-on', on ? '1' : '0');
        if (on) {
            btn.style.setProperty('background', lockColor(), 'important');
            btn.style.setProperty('color', '#fff', 'important');
            btn.style.setProperty('border-color', lockColor(), 'important');
        } else {
            btn.style.removeProperty('background');
            btn.style.removeProperty('color');
            btn.style.removeProperty('border-color');
        }
    }
    function ratioTabName(tab) {
        if (tab === 'livepaint') return '实时绘画';
        if (tab === 'batch') return '批量任务';
        return '工作流';
    }
    function toggleRatioLock(tab) {
        ratioLock[tab] = !ratioLock[tab];
        if (ratioLock[tab]) {
            var s = readRatioWH(tab);
            if (s.w > 0 && s.h > 0) ratioVal[tab] = s.w / s.h;
            log('→ ' + ratioTabName(tab) + '：已锁定宽高比', 'info');
        } else {
            log('→ ' + ratioTabName(tab) + '：已解除宽高比锁定', 'info');
        }
        applyRatioLockUI(tab);
    }
    function applyRatioInput(tab, changed) {
        if (!ratioLock[tab]) return;
        var ids = ratioInputIds(tab);
        var wEl = $(ids.w), hEl = $(ids.h);
        if (!wEl || !hEl) return;
        var w = parseInt(wEl.value, 10) || 0;
        var h = parseInt(hEl.value, 10) || 0;
        var r = ratioVal[tab];
        if (changed === 'w') {
            if (w > 0) h = Math.max(1, Math.round(w / r));
        } else {
            if (h > 0) w = Math.max(1, Math.round(h * r));
        }
        wEl.value = w;
        hEl.value = h;
    }
    // 批量任务输出分辨率（独立于普通图像缩放控件）
    function getBatchResizeSize() {
        var wEl = $('batchOutWidth'), hEl = $('batchOutHeight');
        return {
            w: parseInt(wEl && wEl.value, 10) || 0,
            h: parseInt(hEl && hEl.value, 10) || 0
        };
    }
    // 解析 psCmd('doc_size') 返回："画布WxH|图层XxYxWxH"
    function parseDocSize(sizeStr) {
        if (!sizeStr || String(sizeStr).indexOf('x') < 0) return null;
        var parts = String(sizeStr).trim().split('|');
        var canvas = parts[0].split('x');
        if (canvas.length !== 2) return null;
        var w = parseInt(canvas[0], 10);
        var h = parseInt(canvas[1], 10);
        if (!w || !h) return null;
        return { w: w, h: h };
    }
    // 在 API 工作流里找“最终输出（预览/保存）直接读取其图像”的那个 ImageResize+ 节点
    function detectResizeNodeId(api) {
        if (!api) return null;
        var resizeNodes = [], outputNodes = [];
        for (var nid in api) {
            if (!api[nid]) continue;
            if (api[nid].class_type === 'ImageResize+') resizeNodes.push(nid);
            if (api[nid].class_type === 'PreviewImage' || api[nid].class_type === 'SaveImage') outputNodes.push(nid);
        }
        for (var i = 0; i < resizeNodes.length; i++) {
            var rn = resizeNodes[i];
            for (var j = 0; j < outputNodes.length; j++) {
                var outs = api[outputNodes[j]].inputs || {};
                for (var k in outs) {
                    if (Array.isArray(outs[k]) && String(outs[k][0]) === String(rn)) return rn;
                }
            }
        }
        return null;
    }
    // 旁路图像缩放节点：把读取该节点输出的连线改接到它的 image 上游输入，
    // 再从本次提交的工作流里删掉该节点 —— 完全不参与运算，输出即原图
    function bypassResizeNode(workflow, nodeId) {
        var node = workflow[nodeId];
        if (!node || !node.inputs) return { ok: false, reason: '节点不存在' };
        var upstream = node.inputs.image;
        if (!Array.isArray(upstream) || upstream.length < 2 || !workflow[String(upstream[0])]) {
            return { ok: false, reason: '没有接入图像输入（image）' };
        }
        // 收集所有引用该节点输出的下游输入
        var refs = [];
        for (var id in workflow) {
            var ins = workflow[id] && workflow[id].inputs;
            if (!ins) continue;
            for (var k in ins) {
                var v = ins[k];
                if (Array.isArray(v) && String(v[0]) === String(nodeId)) {
                    refs.push({ ins: ins, key: k, slot: Number(v[1]) });
                }
            }
        }
        if (!refs.length) return { ok: false, reason: '没有下游节点引用它' };
        // ImageResize+ 只有一路 IMAGE 输出，所有下游都应在第 0 槽
        for (var i = 0; i < refs.length; i++) {
            if (refs[i].slot !== 0) return { ok: false, reason: '存在非图像输出的引用' };
        }
        for (var j = 0; j < refs.length; j++) {
            refs[j].ins[refs[j].key] = [String(upstream[0]), upstream[1]];
        }
        delete workflow[nodeId];
        return { ok: true, count: refs.length };
    }

    // ---------- 遮罩画笔（自动检测需要遮罩输入的工作流） ----------
    var maskState = {
        targets: [],        // [{nodeId, input}]：当前工作流的遮罩输入位置
        painted: false,
        drawing: false,
        size: 40,
        color: '#ff3b3b',    // 画笔颜色（仅预览着色，导出遮罩仍为白色）
        workW: 0, workH: 0,
        imgW: 0, imgH: 0,
        hasBg: false,
        lastX: 0, lastY: 0,
        bgCanvas: null,
        maskCanvas: null,
        tintCanvas: null,
        rafPending: false,
        lastCursorEvent: null
    };

    // 检测遮罩输入：某节点的 MASK 输入连到了图片加载节点（LoadImage / LoadImageGoohai 等）的 MASK 输出（槽 1）
    // 这类工作流原本要靠外部编辑图片的通道来产生遮罩，正好用画笔接管
    // 图片加载节点判定（标准 LoadImage + LoadImageGoohai / 各类自定义图像加载器）
    function isImageLoaderType(t) {
        t = t || '';
        if (/LoadImageMask|ImageMask|MaskLoad/i.test(t)) return false;   // 遮罩加载器，输出不是图片
        return /LoadImage|ImageLoad|Load.*Image|Image.*Load/i.test(t);
    }
    function detectMaskTargets(api, graphNodes) {
        var out = [];
        if (!api) return out;
        // 用画布节点信息取得每个输入的类型（API 层没有类型）
        var inputTypes = {};
        if (graphNodes && graphNodes.length) {
            graphNodes.forEach(function (n) {
                var t = {};
                (n.inputs || []).forEach(function (inp) {
                    if (inp && inp.name) t[inp.name] = inp.type;
                });
                inputTypes[String(n.id)] = t;
            });
        }
        for (var id in api) {
            var ins = api[id] && api[id].inputs;
            if (!ins) continue;
            for (var k in ins) {
                var v = ins[k];
                if (!Array.isArray(v) || v.length !== 2) continue;
                var srcNode = api[String(v[0])];
                if (!srcNode || Number(v[1]) !== 1) continue;
                if (!/LoadImage/i.test(srcNode.class_type || '')) continue;
                var gt = inputTypes[String(id)] ? inputTypes[String(id)][k] : null;
                if (gt && gt !== 'MASK') continue;   // 有类型信息时必须是 MASK 输入
                out.push({ nodeId: String(id), input: k });
            }
        }
        return out;
    }

    function maskCtx2d() {
        return maskState.maskCanvas ? maskState.maskCanvas.getContext('2d') : null;
    }
    function updateMaskStateLabel() {
        var el = $('maskBrushState');
        if (el) el.textContent = maskState.painted ? '已涂抹' : '未涂抹';
    }
    // 工作分辨率按最长边 1280 限制，避免 CEP 里大图重绘卡顿；导出时再放大到实际像素
    function ensureMaskCanvases(w, h) {
        var canvas = $('maskCanvas');
        if (!canvas) return;
        var scale = Math.min(1, 1280 / Math.max(w, h));
        var ww = Math.max(1, Math.round(w * scale));
        var wh = Math.max(1, Math.round(h * scale));
        if (ww === maskState.workW && wh === maskState.workH && maskState.maskCanvas) return;
        maskState.workW = ww;
        maskState.workH = wh;
        canvas.width = ww;
        canvas.height = wh;
        maskState.maskCanvas = document.createElement('canvas');
        maskState.maskCanvas.width = ww;
        maskState.maskCanvas.height = wh;
        maskState.tintCanvas = document.createElement('canvas');
        maskState.tintCanvas.width = ww;
        maskState.tintCanvas.height = wh;
        maskState.painted = false;
        updateMaskStateLabel();
    }
    function redrawMaskView() {
        var canvas = $('maskCanvas');
        if (!canvas) return;
        var ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (maskState.bgCanvas) {
            ctx.drawImage(maskState.bgCanvas, 0, 0, canvas.width, canvas.height);
        }
        if (maskState.maskCanvas && maskState.tintCanvas) {
            var tc = maskState.tintCanvas.getContext('2d');
            tc.clearRect(0, 0, maskState.tintCanvas.width, maskState.tintCanvas.height);
            tc.drawImage(maskState.maskCanvas, 0, 0);
            tc.globalCompositeOperation = 'source-in';
            tc.fillStyle = maskState.color || '#ff3b3b';
            tc.fillRect(0, 0, maskState.tintCanvas.width, maskState.tintCanvas.height);
            tc.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 0.55;
            ctx.drawImage(maskState.tintCanvas, 0, 0);
            ctx.globalAlpha = 1;
        }
        if (!maskState.hasBg) {
            ctx.fillStyle = '#8a8a96';
            ctx.font = '12px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('点击「载入当前画面」后即可涂抹', canvas.width / 2, canvas.height / 2);
            ctx.textAlign = 'left';
        }
    }
    function scheduleMaskRedraw() {
        if (maskState.rafPending) return;
        maskState.rafPending = true;
        var raf = window.requestAnimationFrame || function (f) { setTimeout(f, 16); };
        raf(function () {
            maskState.rafPending = false;
            redrawMaskView();
        });
    }
    function maskPoint(e) {
        var canvas = $('maskCanvas');
        var rect = canvas.getBoundingClientRect();
        return {
            x: ((e.clientX - rect.left) / (rect.width || 1)) * canvas.width,
            y: ((e.clientY - rect.top) / (rect.height || 1)) * canvas.height
        };
    }
    function maskStartStroke(e) {
        if (!maskState.maskCanvas) { log('请先点击「载入当前画面」', 'warn'); return; }
        var p = maskPoint(e);
        maskState.drawing = true;
        maskState.lastX = p.x;
        maskState.lastY = p.y;
        var mc = maskCtx2d();
        mc.fillStyle = '#ffffff';
        mc.beginPath();
        mc.arc(p.x, p.y, maskState.size / 2, 0, Math.PI * 2);
        mc.fill();
        if (!maskState.painted) { maskState.painted = true; updateMaskStateLabel(); }
        scheduleMaskRedraw();
    }
    function maskMoveStroke(e) {
        if (!maskState.drawing || !maskState.maskCanvas) return;
        var p = maskPoint(e);
        var mc = maskCtx2d();
        mc.strokeStyle = '#ffffff';
        mc.lineWidth = maskState.size;
        mc.lineCap = 'round';
        mc.lineJoin = 'round';
        mc.beginPath();
        mc.moveTo(maskState.lastX, maskState.lastY);
        mc.lineTo(p.x, p.y);
        mc.stroke();
        maskState.lastX = p.x;
        maskState.lastY = p.y;
        if (!maskState.painted) { maskState.painted = true; updateMaskStateLabel(); }
        scheduleMaskRedraw();
    }
    function clearMaskUI() {
        if (maskState.maskCanvas) {
            var mc = maskCtx2d();
            mc.clearRect(0, 0, maskState.workW, maskState.workH);
        }
        maskState.painted = false;
        updateMaskStateLabel();
        redrawMaskView();
    }
    function setMaskBackground(img) {
        maskState.imgW = img.naturalWidth || img.width;
        maskState.imgH = img.naturalHeight || img.height;
        ensureMaskCanvases(maskState.imgW, maskState.imgH);
        maskState.bgCanvas = document.createElement('canvas');
        maskState.bgCanvas.width = maskState.workW;
        maskState.bgCanvas.height = maskState.workH;
        maskState.bgCanvas.getContext('2d').drawImage(img, 0, 0, maskState.workW, maskState.workH);
        maskState.hasBg = true;
        redrawMaskView();
    }
    // 把涂抹区域导出为白遮罩/黑背景的 PNG（base64），尺寸对齐实际取图
    function exportMaskB64(targetW, targetH) {
        if (!maskState.maskCanvas || !maskState.painted) return null;
        var w = Math.max(1, Math.round(targetW || maskState.imgW || maskState.workW));
        var h = Math.max(1, Math.round(targetH || maskState.imgH || maskState.workH));
        var out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        var c = out.getContext('2d');
        c.fillStyle = '#000000';
        c.fillRect(0, 0, w, h);
        c.drawImage(maskState.maskCanvas, 0, 0, w, h);
        var url = out.toDataURL('image/png');
        return url.substring(url.indexOf(',') + 1);
    }
    // 读取 base64 图片的真实像素尺寸
    function imageSizeOfB64(b64) {
        return new Promise(function (resolve) {
            try {
                var img = new Image();
                img.onload = function () { resolve({ w: img.naturalWidth, h: img.naturalHeight }); };
                img.onerror = function () { resolve(null); };
                img.src = 'data:image/jpeg;base64,' + b64;
            } catch (e) { resolve(null); }
        });
    }
    // 载入当前画面作为涂抹底图（保留选区，不影响用户当前操作）
    async function loadMaskPreview() {
        try {
            var source = $('source') ? $('source').value : 'active_layer';
            if (source === 'none') { log('当前取图来源为「不取图」，无法载入画面', 'warn'); return; }
            log('→ 载入当前画面（' + source + '）…', 'info');
            var tempPath = await psCmd('temp');
            var outFile = tempPath + '/mask_preview_' + Date.now() + '.jpg';
            await psCmd('capture', source, outFile, true);
            var b64 = window.PS.fsReadB64(outFile);
            if (!b64) { log('✗ 读取画面失败', 'err'); return; }
            var img = new Image();
            img.onload = function () {
                setMaskBackground(img);
                // 每次重新载入画面都清空上一次的涂抹，避免旧遮罩残留
                clearMaskUI();
                log('✓ 画面已载入（' + img.naturalWidth + 'x' + img.naturalHeight + '），遮罩已重置，可直接涂抹', 'ok');
            };
            img.onerror = function () { log('✗ 画面解析失败', 'err'); };
            img.src = 'data:image/jpeg;base64,' + b64;
        } catch (e) {
            log('✗ 载入画面失败：' + (e.message || e), 'err');
        }
    }
    // 画笔光标：用圆圈表示笔刷大小（随画布显示缩放换算）
    function updateMaskCursor(e) {
        var canvas = $('maskCanvas');
        var cur = $('maskBrushCursor');
        if (!canvas || !cur || !e) return;
        var rect = canvas.getBoundingClientRect();
        var scale = (rect.width || 1) / (canvas.width || 1);
        var d = Math.max(4, maskState.size * scale);
        cur.style.width = d + 'px';
        cur.style.height = d + 'px';
        cur.style.left = (e.clientX - rect.left) + 'px';
        cur.style.top = (e.clientY - rect.top) + 'px';
        cur.style.display = 'block';
        maskState.lastCursorEvent = e;
    }
    function hideMaskCursor() {
        var cur = $('maskBrushCursor');
        if (cur) cur.style.display = 'none';
    }
    function initMaskBrush() {
        var canvas = $('maskCanvas');
        if (!canvas) return;
        redrawMaskView();
        var sizeEl = $('maskBrushSize');
        if (sizeEl) {
            // 恢复上次设置好的画笔大小（4-200）
            var savedBrush = parseInt(localStorage.getItem('comfyui-mask-brush-size') || '', 10);
            if (isFinite(savedBrush) && savedBrush >= 4 && savedBrush <= 200) {
                sizeEl.value = savedBrush;
                var lbl0 = $('maskBrushSizeVal');
                if (lbl0) lbl0.textContent = savedBrush;
            }
            maskState.size = parseInt(sizeEl.value, 10) || 40;
            sizeEl.oninput = function () {
                maskState.size = parseInt(this.value, 10) || 40;
                var v = $('maskBrushSizeVal');
                if (v) v.textContent = maskState.size;
                try { localStorage.setItem('comfyui-mask-brush-size', String(maskState.size)); } catch (e) {}
                // 拖动滑杆时若鼠标仍停在画布上，实时更新圆圈大小
                if (maskState.lastCursorEvent) updateMaskCursor(maskState.lastCursorEvent);
            };
        }
        canvas.addEventListener('mousemove', updateMaskCursor);
        canvas.addEventListener('mouseenter', updateMaskCursor);
        canvas.addEventListener('mouseleave', hideMaskCursor);
        canvas.addEventListener('mousedown', maskStartStroke);

        // 画笔颜色：恢复上次选择，点击切换并持久保存
        var dots = document.querySelectorAll('#maskColorPicker .mask-color-dot');
        function applyMaskColor(color, persist) {
            maskState.color = color || '#ff3b3b';
            Array.prototype.forEach.call(dots, function (d) {
                if (d.dataset.color.toLowerCase() === maskState.color.toLowerCase()) d.classList.add('active');
                else d.classList.remove('active');
            });
            if (persist) { try { localStorage.setItem('comfyui-mask-brush-color', maskState.color); } catch (e) {} }
            redrawMaskView();
        }
        var savedColor = '';
        try { savedColor = localStorage.getItem('comfyui-mask-brush-color') || ''; } catch (e) {}
        applyMaskColor(savedColor || maskState.color, false);
        Array.prototype.forEach.call(dots, function (d) {
            d.onclick = function () { applyMaskColor(this.dataset.color, true); };
        });
        window.addEventListener('mousemove', maskMoveStroke);
        window.addEventListener('mouseup', function () { maskState.drawing = false; });
        window.addEventListener('resize', function () {
            if (maskState.lastCursorEvent) updateMaskCursor(maskState.lastCursorEvent);
        });
        if ($('btnMaskLoad')) $('btnMaskLoad').onclick = loadMaskPreview;
        if ($('btnMaskClear')) $('btnMaskClear').onclick = clearMaskUI;
    }
    // ---------- 日志 ----------
    function log(msg, cls) {
        var el = $('log');
        var div = document.createElement('div');
        div.className = cls || '';
        div.textContent = msg;
        el.appendChild(div);
        el.scrollTop = el.scrollHeight;
    }
    var PROGRESS_STYLE_KEY = 'comfyui-progress-style';
    var PROGRESS_MINIMAL_COLOR_KEY = 'comfyui-progress-minimal-color';
    var PROGRESS_FLAME_COLOR_KEY = 'comfyui-progress-flame-color';
    var PROGRESS_LIGHTNING_COLOR_KEY = 'comfyui-progress-lightning-color';
    var PROGRESS_MINIMAL_COLOR_DEFAULT = '#4f8df7';
    var PROGRESS_FLAME_COLOR_DEFAULT = '#2a7dff';
    var PROGRESS_LIGHTNING_COLOR_DEFAULT = '#ff232b';
    var progressStyleCurrent = 'default';
    var progressMinimalColor = PROGRESS_MINIMAL_COLOR_DEFAULT;
    var progressFlameColor = PROGRESS_FLAME_COLOR_DEFAULT;
    var progressLightningColor = PROGRESS_LIGHTNING_COLOR_DEFAULT;
    try {
        var savedMinimalColor = parseHex6Flexible(localStorage.getItem(PROGRESS_MINIMAL_COLOR_KEY));
        if (savedMinimalColor) progressMinimalColor = savedMinimalColor;
        var savedFlameColor = parseHex6Flexible(localStorage.getItem(PROGRESS_FLAME_COLOR_KEY));
        if (savedFlameColor) progressFlameColor = savedFlameColor;
        var savedLightningColor = parseHex6Flexible(localStorage.getItem(PROGRESS_LIGHTNING_COLOR_KEY));
        if (savedLightningColor) progressLightningColor = savedLightningColor;
    } catch (eProgressColorInit) {}
    var progressPct = 0;
    var progressFlameBar = null;
    var progressLightningBar = null;
    function getProgressFlameBar() {
        if (!window.RocketFlameBar) return null;
        if (!progressFlameBar) {
            var canvas = $('progressFlameFx');
            var track = $('progressTrack');
            if (!canvas || !track) return null;
            progressFlameBar = new window.RocketFlameBar(canvas, track, { res: 0.72, color: progressFlameColor });
        }
        return progressFlameBar;
    }
    function getProgressLightningBar() {
        if (!window.RedLightningBar) return null;
        if (!progressLightningBar) {
            var canvas = $('progressLightningFx');
            var track = $('progressTrack');
            if (!canvas || !track) return null;
            progressLightningBar = new window.RedLightningBar(canvas, track, { res: 0.85, color: progressLightningColor });
        }
        return progressLightningBar;
    }
    function syncProgressFx(forceResize) {
        var wrap = $('progressWrap');
        if (!wrap) return;
        var isFlame = progressStyleCurrent === 'flame';
        var isLightning = progressStyleCurrent === 'lightning';
        var isMinimal = progressStyleCurrent === 'minimal';
        var wasFlame = wrap.classList.contains('flame-mode');
        var wasLightning = wrap.classList.contains('lightning-mode');
        wrap.classList.toggle('flame-mode', isFlame);
        wrap.classList.toggle('lightning-mode', isLightning);
        wrap.classList.toggle('minimal-mode', isMinimal);

        if (!isFlame && progressFlameBar && progressFlameBar.active) progressFlameBar.setActive(false);
        if (!isLightning && progressLightningBar && progressLightningBar.active) progressLightningBar.setActive(false);

        var wantActive = wrap.classList.contains('animate');

        if (isFlame) {
            var fbar = getProgressFlameBar();
            if (fbar) {
                if (forceResize || !wasFlame) fbar.resize();
                fbar.setProgress(progressPct, !!forceResize);
                if (wantActive !== !!fbar.active) fbar.setActive(wantActive);
            }
        }
        if (isLightning) {
            var lbar = getProgressLightningBar();
            if (lbar) {
                if (forceResize || !wasLightning) lbar.resize();
                lbar.setProgress(progressPct, !!forceResize);
                if (wantActive !== !!lbar.active) lbar.setActive(wantActive);
            }
        }
    }
    function applyProgressStyle(style) {
        progressStyleCurrent = (style === 'flame' || style === 'lightning' || style === 'minimal') ? style : 'default';
        var radios = document.querySelectorAll('input[name="progressStyle"]');
        Array.prototype.forEach.call(radios, function (r) { r.checked = (r.value === progressStyleCurrent); });
        syncProgressFx(true);
    }
    function progressHexToRgb(hex) {
        var n = parseInt((parseHex6Flexible(hex) || '#000000').slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function progressMixRgb(a, b, t) {
        return [
            Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t)
        ];
    }
    function progressRgbCss(c) {
        return 'rgb(' + c[0] + ', ' + c[1] + ', ' + c[2] + ')';
    }
    function progressRgbaCss(c, a) {
        return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + a + ')';
    }
    function refreshProgressColorStyle() {
        var css = '';
        var black = [0, 0, 0], white = [255, 255, 255];
        if (progressMinimalColor !== PROGRESS_MINIMAL_COLOR_DEFAULT) {
            var mb = progressHexToRgb(progressMinimalColor);
            var mTop = progressMixRgb(mb, white, 0.26);
            var mBottom = progressMixRgb(mb, black, 0.26);
            var mEdge = progressMixRgb(mb, black, 0.62);
            css += '.progress-wrap.minimal-mode{'
                + '--min-progress-bg:linear-gradient(180deg,' + progressRgbCss(mTop) + ' 0%,' + progressRgbCss(mb) + ' 48%,' + progressRgbCss(mBottom) + ' 100%);'
                + '--min-progress-edge:' + progressRgbaCss(mEdge, 0.55) + ';'
                + '--min-progress-glow:' + progressRgbaCss(mb, 0.22) + ';}';
        }
        if (progressFlameColor !== PROGRESS_FLAME_COLOR_DEFAULT) {
            var fb = progressHexToRgb(progressFlameColor);
            var fTop = progressMixRgb(fb, black, 0.88);
            var fBottom = progressMixRgb(fb, black, 0.96);
            var fRing = progressMixRgb(fb, white, 0.35);
            var fEdge = progressMixRgb(fb, white, 0.55);
            var f1 = progressMixRgb(fb, black, 0.45);
            var f3 = progressMixRgb(fb, white, 0.35);
            var f4 = progressMixRgb(fb, white, 0.65);
            var fInner = progressMixRgb(fb, black, 0.80);
            var fTip = progressMixRgb(fb, white, 0.55);
            css += '.progress-wrap.flame-mode{'
                + '--flame-track-bg:linear-gradient(180deg,' + progressRgbCss(fTop) + ',' + progressRgbCss(fBottom) + ');'
                + '--flame-track-ring:' + progressRgbaCss(fRing, 0.24) + ';'
                + '--flame-track-glow:' + progressRgbaCss(fb, 0.22) + ';'
                + '--flame-track-edge:' + progressRgbaCss(fEdge, 0.10) + ';'
                + '--flame-progress-bg:linear-gradient(90deg,' + progressRgbCss(f1) + ' 0%,' + progressRgbCss(fb) + ' 42%,' + progressRgbCss(f3) + ' 80%,' + progressRgbCss(f4) + ' 100%);'
                + '--flame-progress-inner:' + progressRgbaCss(fInner, 0.5) + ';'
                + '--flame-progress-glow:' + progressRgbaCss(fb, 0.45) + ';'
                + '--flame-tip-fade:' + progressRgbaCss(fTip, 0) + ';'
                + '--flame-tip:' + progressRgbaCss(fTip, 0.85) + ';}';
        }
        if (progressLightningColor !== PROGRESS_LIGHTNING_COLOR_DEFAULT) {
            var lb = progressHexToRgb(progressLightningColor);
            var lTop = progressMixRgb(lb, black, 0.885);
            var lBottom = progressMixRgb(lb, black, 0.958);
            var lRing = progressMixRgb(lb, white, 0.12);
            var lEdge = progressMixRgb(lb, white, 0.42);
            var l1 = progressMixRgb(lb, black, 0.62);
            var l2 = progressMixRgb(lb, black, 0.24);
            var l4 = progressMixRgb(lb, white, 0.22);
            var lInner = progressMixRgb(lb, black, 0.90);
            css += '.progress-wrap.lightning-mode{'
                + '--lt-track-bg:linear-gradient(180deg,' + progressRgbCss(lTop) + ',' + progressRgbCss(lBottom) + ');'
                + '--lt-track-ring:' + progressRgbaCss(lRing, 0.28) + ';'
                + '--lt-track-glow:' + progressRgbaCss(lb, 0.20) + ';'
                + '--lt-track-edge:' + progressRgbaCss(lEdge, 0.12) + ';'
                + '--lt-progress-bg:linear-gradient(90deg,' + progressRgbCss(l1) + ' 0%,' + progressRgbCss(l2) + ' 38%,' + progressRgbCss(lb) + ' 74%,' + progressRgbCss(l4) + ' 100%);'
                + '--lt-progress-inner:' + progressRgbaCss(lInner, 0.55) + ';'
                + '--lt-progress-glow:' + progressRgbaCss(lb, 0.55) + ';}';
        }
        var old = document.getElementById('progress-color-style');
        if (!css) {
            if (old) old.remove();
            return;
        }
        var style = old || document.createElement('style');
        style.id = 'progress-color-style';
        style.textContent = css;
        if (!old) document.head.appendChild(style);
    }
    function applyProgressMinimalColor(color, persist, skipHexSync) {
        progressMinimalColor = parseHex6Flexible(color) || PROGRESS_MINIMAL_COLOR_DEFAULT;
        var inp = $('minimalColorInput'), hexEl = $('minimalColorHex');
        if (inp) inp.value = progressMinimalColor;
        if (hexEl && !skipHexSync) hexEl.value = progressMinimalColor.toUpperCase();
        refreshProgressColorStyle();
        if (persist) {
            try {
                localStorage.setItem(PROGRESS_MINIMAL_COLOR_KEY, progressMinimalColor);
                if (window.__prefsFlush) window.__prefsFlush([PROGRESS_MINIMAL_COLOR_KEY]);
            } catch (e) {}
        }
    }
    function applyProgressFlameColor(color, persist, skipHexSync) {
        progressFlameColor = parseHex6Flexible(color) || PROGRESS_FLAME_COLOR_DEFAULT;
        var inp = $('flameColorInput'), hexEl = $('flameColorHex');
        if (inp) inp.value = progressFlameColor;
        if (hexEl && !skipHexSync) hexEl.value = progressFlameColor.toUpperCase();
        refreshProgressColorStyle();
        if (progressFlameBar && typeof progressFlameBar.setColor === 'function') progressFlameBar.setColor(progressFlameColor);
        if (persist) {
            try {
                localStorage.setItem(PROGRESS_FLAME_COLOR_KEY, progressFlameColor);
                if (window.__prefsFlush) window.__prefsFlush([PROGRESS_FLAME_COLOR_KEY]);
            } catch (e) {}
        }
    }
    function applyProgressLightningColor(color, persist, skipHexSync) {
        progressLightningColor = parseHex6Flexible(color) || PROGRESS_LIGHTNING_COLOR_DEFAULT;
        var inp = $('lightningColorInput'), hexEl = $('lightningColorHex');
        if (inp) inp.value = progressLightningColor;
        if (hexEl && !skipHexSync) hexEl.value = progressLightningColor.toUpperCase();
        refreshProgressColorStyle();
        if (progressLightningBar && typeof progressLightningBar.setColor === 'function') progressLightningBar.setColor(progressLightningColor);
        if (persist) {
            try {
                localStorage.setItem(PROGRESS_LIGHTNING_COLOR_KEY, progressLightningColor);
                if (window.__prefsFlush) window.__prefsFlush([PROGRESS_LIGHTNING_COLOR_KEY]);
            } catch (e) {}
        }
    }
    function setProgress(pct) {
        var bar = $('progress');
        var wrap = $('progressWrap');
        var n = Math.max(0, Math.min(100, +pct || 0));
        progressPct = n;
        if (n <= 0) {
            bar.style.width = '0%';
            wrap.classList.remove('animate');
        } else {
            bar.style.width = n + '%';
            wrap.classList.add('animate');
        }
        syncProgressFx(false);
    }
    function setStatus(txt) {
        var el = $('progressStatus');
        if (!el) return;
        var text = txt || '';
        var failed = /^(部分)?失败/.test(text);
        el.textContent = text;
        if (el.classList) el.classList.toggle('status-failed', failed);
        el.title = failed ? text : '';
    }
    // 从异常中提取简短可读的失败原因，用于状态栏“空闲”位置的失败提示
    function briefFailureReason(e, fallback, opts) {
        var isApi = !!(opts && opts.api);
        var raw = '';
        if (e && typeof e === 'object' && e.message) raw = String(e.message);
        else if (typeof e === 'string') raw = e;
        else if (e && typeof e === 'object') {
            try { raw = JSON.stringify(e); } catch (err) { raw = String(e); }
        } else if (e != null) raw = String(e);
        raw = raw.replace(/^Error:\s*/i, '').replace(/\s+/g, ' ').trim();
        if (!raw) return fallback || '未知错误';
        if (raw.charAt(0) === '{' || raw.charAt(0) === '[') {
            try {
                var j = JSON.parse(raw);
                var detail = '';
                if (j && j.node_errors && typeof j.node_errors === 'object') {
                    var nid = Object.keys(j.node_errors)[0];
                    var ne = nid ? j.node_errors[nid] : null;
                    var cls = ne && ne.class_type ? ne.class_type : (nid ? ('节点 ' + nid) : '');
                    var err0 = ne && ne.errors && ne.errors[0];
                    var em = (err0 && err0.message) || '';
                    var ed = (err0 && err0.details) || '';
                    var comb = em + ' ' + ed;
                    if (cls) {
                        if (/Value not in list/i.test(comb)) detail = cls + ' 参数值无效';
                        else if (/Required input is missing/i.test(comb)) detail = cls + ' 缺少必填项';
                        else if (em) detail = cls + '：' + em;
                    } else if (em) detail = em;
                }
                if (!detail && j && j.error) {
                    if (j.error.type === 'prompt_outputs_failed_validation' || /failed validation/i.test(j.error.message || '')) detail = '工作流校验失败';
                    else if (j.error.message) detail = j.error.message;
                }
                raw = detail || '提交工作流失败';
            } catch (err) {
                if (/^[\{\[]/.test(raw)) raw = '提交工作流失败';
            }
        }
        var rules = [
            [/未找到在线的 ComfyUI|ECONNREFUSED|ECONNRESET|ETIMEDOUT/i, 'ComfyUI 未连接'],
            [/等待超时|timeout/i, '等待超时'],
            [/ComfyUI 执行出错/, 'ComfyUI 执行出错'],
            [/请先在左侧选择一个内置工作流|未选择工作流/, '未选择工作流'],
            [/没有激活的选区|没有选区|未设置选区|选区为空/, '没有设置选区'],
            [/上传图片失败/, '上传图片失败'],
            [/未取到.*结果图像|未获取到生成图片/, '未取到结果图像'],
            [/读取批量图片失败/, '读取图片失败'],
            [/面板无法读写本地文件|取不到 PS 临时目录|读取捕获文件失败/, 'Photoshop 通信失败'],
            [/写入结果/, '写入结果失败'],
            [/工作流数据格式无效|转换失败/, '工作流解析失败'],
            [/Unexpected token|Unexpected end of JSON/i, '响应解析失败'],
            [/请先选择平台/, '未选择 API 平台'],
            [/请填写 API 地址和 Key/, '未填写 API 地址或 Key'],
            [/请输入提示词/, '未填写提示词'],
            [/API 返回非 JSON/, 'API 返回异常'],
            [/账户余额不足|insufficient.*balance/i, 'API 余额不足'],
            [/API Key 无效|unauthorized|invalid.*key/i, 'API Key 无效'],
            [/请求过于频繁|rate.*limit|too.*many.*requests/i, 'API 请求过于频繁'],
            [/模型不存在|model.*not.*found/i, '模型不存在']
        ];
        if (isApi && /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(raw)) return '网络请求失败';
        if (!isApi && /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(raw)) return 'ComfyUI 未连接';
        for (var i = 0; i < rules.length; i++) if (rules[i][0].test(raw)) return rules[i][1];
        raw = raw.replace(/^ComfyUI 执行出错：\s*/, 'ComfyUI 执行出错：');
        if (raw.length > 24) raw = raw.slice(0, 23) + '…';
        return raw || fallback || '未知错误';
    }
    // 批量任务计数：图片总数 + 当前第几张；total<=0 时隐藏
    function setBatchCounter(idx, total) {
        var el = $('batchCounter');
        if (!el) return;
        if (total > 0) {
            el.style.display = 'block';
            el.textContent = '图片总数：' + total + '　正在完成第 ' + idx + ' 张';
        } else {
            el.style.display = 'none';
            el.textContent = '';
        }
    }

    // ---------- 设置持久化（启动/面板打开时恢复上次配置，修改时自动保存） ----------
    var SETTINGS_KEY = 'comfyui-ps-settings';
    var SIMPLE_FIELDS = ['wfDir', 'source', 'importMode', 'promptText', 'promptNodeCustom', 'livePaintNodeId', 'batchOutWidth', 'batchOutHeight'];
    function collectSettings() {
        var s = {};
        SIMPLE_FIELDS.forEach(function (id) { s[id] = $(id).value; });
        s.wfSel = $('wfSel').value;
        s.overrideSel = $('overrideSel').value;
        s.promptSel = $('promptSel').value;
        if ($('randomSeed')) s.randomSeed = $('randomSeed').checked;
        return s;
    }
    function saveSettings() {
        try {
            // 先读取现有设置，避免覆盖
            var s = {};
            try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) {}
            SIMPLE_FIELDS.forEach(function (id) {
                var el = $(id); if (el) s[id] = String(el.value || '');
            });
            s.wfSel = $('wfSel') ? $('wfSel').value : '';
            s.overrideSel = $('overrideSel') ? $('overrideSel').value : 'auto';
            s.promptSel = $('promptSel') ? $('promptSel').value : 'auto';
            if ($('randomSeed')) s.randomSeed = $('randomSeed').checked;
            // API 设置持久化
            if ($('apiPlatform')) s.apiPlatform = $('apiPlatform').value;
            if ($('apiUrl')) s.apiUrl = $('apiUrl').value;
            if ($('apiKey')) s.apiKey = $('apiKey').value;
            if ($('apiModel')) s.apiModel = $('apiModel').value;
            if ($('apiImportMode')) s.apiImportMode = $('apiImportMode').value;
            if ($('apiAutoCapture')) s.apiAutoCapture = $('apiAutoCapture').value;
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
        } catch (e) {}
    }
    function restoreSettings() {
        var s = null;
        try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) {}
        if (!s) return;
        SIMPLE_FIELDS.forEach(function (id) {
            var v = s[id];
            if (typeof v === 'string' && $(id)) { try { $(id).value = v; } catch (e) {} }
        });
        // 记住上次选中的工作流（loadWorkflowList 会据此重扫并优先选中）
        // 提示词不随重启保留：启动后由 selectWorkflow 重新填入该工作流的默认提示词
        if (s.wfSel) state.wfName = s.wfSel;
        if (typeof s.randomSeed === 'boolean' && $('randomSeed')) $('randomSeed').checked = s.randomSeed;
        // 分辨率设置按工作流分别记忆，在 selectWorkflow 中恢复
        // 恢复 API 设置
        if (s.apiPlatform && $('apiPlatform')) $('apiPlatform').value = s.apiPlatform;
        if (s.apiUrl && $('apiUrl')) $('apiUrl').value = s.apiUrl;
        if (s.apiKey && $('apiKey')) $('apiKey').value = s.apiKey;
        if (s.apiModel && $('apiModel')) $('apiModel').value = s.apiModel;
        if (s.apiImportMode && $('apiImportMode')) $('apiImportMode').value = s.apiImportMode;
        if (s.apiAutoCapture && $('apiAutoCapture')) $('apiAutoCapture').value = s.apiAutoCapture;
        state._saved = s; // 供工作流下拉就绪后再应用 overrideSel/promptSel
    }
    // 提示词写入节点下拉：按工作流分别记忆（键 = 工作流名）
    function promptSelKey(name) { return 'comfyui-prompt-node:' + (name || ''); }
    function savePromptSel(name, val) {
        if (!name) return;
        try { localStorage.setItem(promptSelKey(name), val || 'auto'); } catch (e) {}
    }
    function loadPromptSel(name) {
        try { return localStorage.getItem(promptSelKey(name)) || ''; } catch (e) { return ''; }
    }
    // 自定义提示词节点 ID：同样按工作流分别记忆
    function promptCustomKey(name) { return 'comfyui-prompt-custom:' + (name || ''); }
    function savePromptCustom(name, val) {
        if (!name) return;
        try { localStorage.setItem(promptCustomKey(name), val || ''); } catch (e) {}
    }
    function loadPromptCustom(name) {
        try { return localStorage.getItem(promptCustomKey(name)) || ''; } catch (e) { return ''; }
    }
    // 取图来源下拉：按工作流分别记忆
    function sourceKey(name) { return 'comfyui-source:' + (name || ''); }
    function saveSource(name, val) {
        if (!name) return;
        try { localStorage.setItem(sourceKey(name), val || 'none'); } catch (e) {}
    }
    function loadSource(name) {
        try { return localStorage.getItem(sourceKey(name)) || ''; } catch (e) { return ''; }
    }
    // 分辨率（宽高比 / 百万像素）：按工作流分别记忆
    function resolutionKey(name) { return 'comfyui-resolution:' + (name || ''); }
    function saveResolution(name, aspect, megapixels) {
        if (!name) return;
        try { localStorage.setItem(resolutionKey(name), JSON.stringify({ aspect: aspect || '', megapixels: megapixels || '' })); } catch (e) {}
    }
    function loadResolution(name) {
        if (!name) return null;
        try { return JSON.parse(localStorage.getItem(resolutionKey(name)) || 'null'); } catch (e) { return null; }
    }

    function applyComplexSettings() {
        var s = state._saved || {};
        if (s.overrideSel) {
            var has = [].slice.call($('overrideSel').options).some(function (o) { return o.value === s.overrideSel; });
            if (has) $('overrideSel').value = s.overrideSel;
        }
        // 提示词节点下拉不在这里恢复：selectWorkflow 会按每个工作流自己的记忆值回选
        state._saved = null;
    }
    function bindAutosave() {
        ['wfDir', 'wfSel', 'source', 'importMode', 'overrideSel', 'promptSel', 'promptText', 'promptNodeCustom', 'randomSeed', 'batchOutWidth', 'batchOutHeight']
            .forEach(function (id) {
                var el = $(id);
                if (!el) return;
                el.addEventListener('change', saveSettings);
                el.addEventListener('input', saveSettings);
            });
        // 提示词写入节点选择：按工作流立即记录并持久化
        if ($('promptSel')) {
            $('promptSel').addEventListener('change', function () {
                savePromptSel(state.localWfName || state.wfName, this.value);
                saveSettings();
                syncPromptTextFromSelectedNode();
            });
        }
        // 自定义提示词节点 ID：按工作流记录（输入即存，清空也会记住）
        if ($('promptNodeCustom')) {
            ['change', 'input', 'blur'].forEach(function (ev) {
                $('promptNodeCustom').addEventListener(ev, function () {
                    savePromptCustom(state.localWfName || state.wfName, this.value);
                });
            });
            ['change', 'blur'].forEach(function (ev) {
                $('promptNodeCustom').addEventListener(ev, function () {
                    syncPromptTextFromSelectedNode();
                });
            });
        }
        // 取图来源：按工作流记录
        if ($('source')) {
            ['change', 'input'].forEach(function (ev) {
                $('source').addEventListener(ev, function () {
                    saveSource(state.localWfName || state.wfName, this.value);
                });
            });
        }
        // API 设置自动保存
        if ($('apiPlatform')) {
            $('apiPlatform').addEventListener('change', saveSettings);
            $('apiPlatform').addEventListener('input', saveSettings);
        }
        ['apiUrl', 'apiKey', 'apiModel', 'apiImportMode', 'apiAutoCapture'].forEach(function (id) {
            var el = $(id);
            if (!el) return;
            var persistApiForm = function () {
                saveSettings();
                // 同步写入当前平台配置并立即落盘，避免只改表单未点“保存配置”导致丢失
                if (window.__apiSyncCurrentForm) window.__apiSyncCurrentForm();
            };
            el.addEventListener('change', persistApiForm);
            el.addEventListener('input', persistApiForm);
        });
            }

    // ---------- 渲染工作流下拉（从 ComfyUI 内置目录读取，随增删同步） ----------
    function loadWorkflowList() {
        state.wfDir = $('wfDir').value.trim();
        var sel = $('wfSel');
        sel.innerHTML = '';
        if (!window.PS.fsAvailable()) { sel.innerHTML = '<option value="">面板无法读取本地文件</option>'; return; }
        var names = window.PS.fsListWorkflows(state.wfDir);
        if (!names || !names.length) {
            // 兜底：用户填写的目录失效时（如重启后 localStorage 丢失、盘符变动、ComfyUI 被移动），
            // 自动定位 ComfyUI 的 workflows 目录，避免“未找到工作流”导致无法启动。
            var auto = window.PS.fsFindWorkflows && window.PS.fsFindWorkflows();
            if (auto) {
                state.wfDir = auto;
                $('wfDir').value = auto;
                saveSettings();
                names = window.PS.fsListWorkflows(auto);
                log('✓ 已自动定位工作流目录：' + auto, 'ok');
            }
        }
        if (!names || !names.length) {
            sel.innerHTML = '<option value="">未找到工作流，请检查目录路径</option>';
            return;
        }
        names.forEach(function (name) {
            var opt = document.createElement('option');
            opt.value = name;
            opt.textContent = name.replace(/\.json$/i, '');
            sel.appendChild(opt);
        });
        // 若当前选中的仍在列表里则保留，否则选第一个
        var keep = names.indexOf(state.wfName);
        var pick = keep >= 0 ? state.wfName : names[0];
        sel.value = pick;
        selectWorkflow(pick, 'workflow');
    }

    // 读取指定节点自带的默认提示词（首个非空字符串 widget）
    function promptTextOfNode(ctx, id) {
        if (!ctx || !id) return '';
        try {
            var node = (ctx.nodes || []).filter(function (n) { return String(n.id) === String(id); })[0];
            if (!node) return '';
            var vals = node.widgets_values || [];
            if (typeof vals[0] === 'string' && vals[0].trim()) return vals[0];
            for (var i = 0; i < vals.length; i++) {
                if (typeof vals[i] === 'string' && vals[i].trim()) return vals[i];
            }
            var ws = node.widgets || [];
            for (var j = 0; j < ws.length; j++) {
                if (ws[j] && typeof ws[j].value === 'string' && ws[j].value.trim()) return ws[j].value;
            }
        } catch (e) {}
        return '';
    }
    function autoPromptNodeId(ctx, primary) {
        try {
            var ps = window.Graph2API.promptSourcesOf(ctx, primary);
            if (ps.length) return ps[ps.length - 1];
            var all = window.Graph2API.listPromptNodes(ctx);
            return all.length ? all[0] : '';
        } catch (e) { return ''; }
    }
    function currentPromptNodeId() {
        var custom = '';
        try { custom = ($('promptNodeCustom') && $('promptNodeCustom').value || '').trim(); } catch (e) {}
        if (custom) return custom;
        var sel = '';
        try { sel = ($('promptSel') && $('promptSel').value) || ''; } catch (e) {}
        return (sel && sel !== 'auto') ? sel : '';
    }
    // 读取工作流自带的默认提示词：优先当前选中/自定义的提示词节点，否则按自动目标节点取值
    function defaultPromptOf(ctx, primary, nodeId) {
        try {
            var want = nodeId || '';
            if (want) {
                var exists = (ctx.nodes || []).some(function (n) { return String(n.id) === String(want); });
                if (exists) return promptTextOfNode(ctx, want);
            }
            return promptTextOfNode(ctx, autoPromptNodeId(ctx, primary));
        } catch (e) {}
        return '';
    }
    // 切换提示词节点 / 自定义节点 ID 后，把输入框内容同步为该节点的默认提示词
    function syncPromptTextFromSelectedNode() {
        try {
            var ptext = $('promptText');
            if (!ptext || ptext.disabled || activeTabName() !== 'workflow' || !state.ctx) return;
            var prim = window.Graph2API.primarySave(state.ctx);
            var selId = currentPromptNodeId();
            var def = defaultPromptOf(state.ctx, prim, selId);
            var changed = ptext.value !== def;
            ptext.value = def;
            var wf = state.localWfName || state.wfName;
            if (wf) {
                state.promptByWf = state.promptByWf || {};
                state.promptByWf[wf] = def;
            }
            var target = selId || autoPromptNodeId(state.ctx, prim);
            if (changed && target) log('→ 已显示节点 ' + target + ' 的默认提示词', 'info');
        } catch (e) {}
    }

    // 实时绘画提示词输入框：重启后首次进入填该工作流默认提示词；切换实时工作流恢复该工作流上次的提示词
    var LIVE_PROMPT_FALLBACK = '将画板上的草稿转化为高清、真实的成品图，完善细节与光影，保持主体轮廓。';
    function syncLivePrompt(ctx, primary, name) {
        var el = $('livepaintPrompt');
        if (!el) return;
        if (!state.livePromptInitDone) {
            el.value = defaultPromptOf(ctx, primary) || LIVE_PROMPT_FALLBACK;
            state.livePromptInitDone = true;
            state.livePromptWf = name;
            return;
        }
        if (state.livePromptWf !== name) {
            var memo = state.livePromptByWf ? state.livePromptByWf[name] : null;
            if (typeof memo === 'string' && memo !== '') {
                el.value = memo;
            } else {
                el.value = defaultPromptOf(ctx, primary) || LIVE_PROMPT_FALLBACK;
            }
            state.livePromptWf = name;
        }
    }

    // 提示词节点的文本输入是否由上游节点提供（如反推提示词节点），是则无需用户输入
    function promptUpstreamLinked(ctx, primary) {
        try {
            var api = ctx.api || {};
            var ps = window.Graph2API.promptSourcesOf(ctx, primary);
            var pid = ps.length ? ps[ps.length - 1] : (window.Graph2API.listPromptNodes(ctx)[0] || null);
            if (!pid || !api[pid]) return false;
            var ins = api[pid].inputs || {};
            if ('text' in ins && Array.isArray(ins.text)) return true;
            for (var k in ins) {
                if (/^(image|filename|model|clip|vae|unet|lora|ckpt)/i.test(k)) continue;
                if (Array.isArray(ins[k]) && k !== 'clip' && k !== 'conditioning') {
                    // 仅当该字段是文本类字段时才判定（排除 clip 等模型连线）
                    if (/text|prompt|positive|negative|caption|desc/i.test(k)) return true;
                }
            }
        } catch (e) {}
        return false;
    }

    // 检测工作流中的 Multiangle Camera 节点（QwenMultiangleCameraNode 等），返回节点 ID 与当前机位
    function detectCameraNode(ctx) {
        try {
            var api = (ctx && ctx.api) || {};
            for (var nid in api) {
                var ct = api[nid] && api[nid].class_type;
                if (!ct) continue;
                if (!/Multiangle|MultiAngle/i.test(ct)) continue;
                if (!/Camera/i.test(ct)) continue;
                var ins = api[nid].inputs || {};
                var num = function (v, dft) {
                    var n = parseFloat(v);
                    return isFinite(n) ? n : dft;
                };
                return {
                    id: String(nid),
                    horizontal: num(ins.horizontal_angle, 0),
                    vertical: num(ins.vertical_angle, 0),
                    zoom: num(ins.zoom, 5)
                };
            }
        } catch (e) {}
        return null;
    }

    // 相机机位 UI：写值 / 读值 / 重置（按工作流分别记忆）；水平角度 0~360（0=正面，90=正右侧面，180=背面，270=正左侧面）
    function cameraStoreKey() {
        var wf = state.localWfName || state.wfName || '';
        return 'comfyui-camera:' + wf;
    }
    function readCameraUI() {
        return {
            horizontal: parseInt($('camHorizontal').value, 10) || 0,
            vertical: parseInt($('camVertical').value, 10) || 0,
            zoom: parseFloat($('camZoom').value) || 0
        };
    }
    var CAMERA_LIMITS = {
        horizontal: { min: 0, max: 360, int: true },
        vertical: { min: -30, max: 60, int: true },
        zoom: { min: 0, max: 10, int: false }
    };
    function clampCameraVal(kind, raw) {
        var lim = CAMERA_LIMITS[kind];
        var n = parseFloat(raw);
        if (!isFinite(n)) return null;
        n = Math.max(lim.min, Math.min(lim.max, n));
        return lim.int ? Math.round(n) : Math.round(n * 10) / 10;
    }
    function camValInRange(raw, kind) {
        var lim = CAMERA_LIMITS[kind];
        var n = parseFloat(raw);
        return isFinite(n) && n >= lim.min && n <= lim.max;
    }
    function applyCameraUI(v, persist) {
        if (!v) return;
        var h = clampCameraVal('horizontal', v.horizontal);
        var vt = clampCameraVal('vertical', v.vertical);
        var z = clampCameraVal('zoom', v.zoom);
        $('camHorizontal').value = (h === null ? 0 : h);
        $('camVertical').value = (vt === null ? 0 : vt);
        $('camZoom').value = (z === null ? 5 : z);
        // 可编辑数值框与滑杆保持同步
        $('camHorizontalVal').value = $('camHorizontal').value;
        $('camVerticalVal').value = $('camVertical').value;
        $('camZoomVal').value = parseFloat($('camZoom').value).toFixed(1);
        if (persist) {
            try { localStorage.setItem(cameraStoreKey(), JSON.stringify(readCameraUI())); } catch (e) {}
        }
    }
    // 数值框输入 -> 写回滑杆 -> 应用
    function commitCameraNumber(kind, rangeId, numId) {
        var numEl = $(numId);
        var val = clampCameraVal(kind, numEl.value);
        if (val === null) { applyCameraUI(readCameraUI(), false); return; }
        $(rangeId).value = val;
        applyCameraUI(readCameraUI(), true);
    }

    // 重绘 / 洗图类工作流：显示“重绘幅度”，运行时写入降噪（denoise）
    function isDenoiseWorkflow(name) {
        return /图像重绘|洗图|图像洗图|重绘洗图/.test(String(name || ''));
    }
    // 在已转换的 API 图里找降噪可写位置：
    // 1) 节点自身有数值型 denoise（KSampler、BasicScheduler 等）
    // 2) denoise 被连线（接到调度器/数值节点）时，跟随到源头节点的数值字段
    function findDenoiseTargets(api) {
        var out = [];
        Object.keys(api || {}).forEach(function (id) {
            var node = api[id];
            var ins = (node && node.inputs) || {};
            if (!Object.prototype.hasOwnProperty.call(ins, 'denoise')) return;
            var cls = node.class_type || '';
            if (typeof ins.denoise === 'number') {
                out.push({ nodeId: id, cls: cls, key: 'denoise', value: ins.denoise, direct: true });
                return;
            }
            if (Array.isArray(ins.denoise)) {
                var srcId = String(ins.denoise[0]);
                var src = api[srcId];
                if (!src || !src.inputs) return;
                var si = src.inputs, key = null;
                var prefer = ['denoise', 'value', 'float', 'number', 'val'];
                for (var i = 0; i < prefer.length; i++) {
                    if (typeof si[prefer[i]] === 'number') { key = prefer[i]; break; }
                }
                if (!key) {
                    Object.keys(si).forEach(function (k) {
                        if (!key && typeof si[k] === 'number') key = k;
                    });
                }
                if (key) {
                    out.push({ nodeId: srcId, cls: src.class_type || '', key: key, value: si[key], direct: false, via: id });
                }
            }
        });
        // Scheduler 类优先（BasicScheduler 等把降噪放在调度器节点上）
        out.sort(function (a, b) {
            var as = /Scheduler/i.test(a.cls) ? 0 : 1;
            var bs = /Scheduler/i.test(b.cls) ? 0 : 1;
            if (as !== bs) return as - bs;
            return String(a.nodeId).localeCompare(String(b.nodeId));
        });
        return out;
    }
    function denoiseStoreKey(name) { return 'comfyui-denoise:' + name; }
    function setDenoiseUI(v) {
        var val = (v === null || v === undefined || isNaN(v)) ? 0.5 : v;
        val = Math.min(1, Math.max(0, Math.round(val * 100) / 100));
        var s = $('denoiseSlider'), n = $('denoiseValue');
        if (s) s.value = val;
        if (n) n.value = val;
    }
    function readDenoiseUI() {
        var n = $('denoiseValue');
        var v = parseFloat(n && n.value);
        if (!isFinite(v)) v = 0.5;
        return Math.min(1, Math.max(0, Math.round(v * 100) / 100));
    }

    // ---------- 生成批次（RepeatLatentBatch / batch_size 等） ----------
    function genBatchStoreKey(name) { return 'comfyui-gen-batch:' + (name || ''); }
    function setGenBatchUI(v) {
        var n = $('genBatchCount');
        if (!n) return;
        var val = parseInt(v, 10);
        if (!isFinite(val) || val < 1) val = 1;
        n.value = Math.min(999, val);
    }
    function readGenBatchUI() {
        var n = $('genBatchCount');
        var v = parseInt(n && n.value, 10);
        if (!isFinite(v) || v < 1) v = 1;
        return Math.min(999, v);
    }
    function nodeDisplayTitle(node) {
        if (!node) return '';
        return String((node._meta && node._meta.title) || node.title || '');
    }
    // 若批次参数被连线到 Primitive/数值节点，沿连线找到真正可写的数值字段
    function resolveBatchNumberInput(api, nodeId, key) {
        var node = api[nodeId];
        if (!node || !node.inputs) return null;
        var raw = node.inputs[key];
        if (typeof raw === 'number' && isFinite(raw)) {
            return { nodeId: String(nodeId), key: key, value: raw, direct: true };
        }
        if (Array.isArray(raw) && raw.length >= 2) {
            var srcId = String(raw[0]);
            var src = api[srcId];
            if (!src || !src.inputs) return null;
            var si = src.inputs;
            var prefer = ['value', 'int', 'number', 'batch_size', 'amount', 'count', 'val'];
            var srcKey = null;
            for (var i = 0; i < prefer.length; i++) {
                if (typeof si[prefer[i]] === 'number' && isFinite(si[prefer[i]])) { srcKey = prefer[i]; break; }
            }
            if (!srcKey) {
                Object.keys(si).forEach(function (k) {
                    if (!srcKey && typeof si[k] === 'number' && isFinite(si[k])) srcKey = k;
                });
            }
            if (srcKey) {
                return { nodeId: srcId, key: srcKey, value: si[srcKey], direct: false, via: String(nodeId), viaKey: key };
            }
        }
        return null;
    }
    // 只识别“生成数量 / Latent 批次”节点，避免把分块、图像列表合并等节点误判为批次
    function findBatchCountTargets(api) {
        var out = [];
        Object.keys(api || {}).forEach(function (id) {
            var node = api[id];
            if (!node || !node.inputs) return;
            var cls = String(node.class_type || '');
            var title = nodeDisplayTitle(node);
            var hay = (cls + ' ' + title).toLowerCase();
            var ins = node.inputs;
            var key = null, score = 0;

            if (/^RepeatLatentBatch$/i.test(cls) || /repeat.*latent.*batch|复制.*latent.*批次|复制.*潜空间.*批次/.test(hay)) {
                key = ['amount', 'batch_size', 'count', 'num_batches'].filter(function (k) { return k in ins; })[0] || null;
                score = 100;
            } else if (/CR Latent Batch Size/i.test(cls) || /latent batch size|潜空间批次大小|latent.*批次大小/.test(hay)) {
                key = ['batch_size', 'amount', 'count'].filter(function (k) { return k in ins; })[0] || null;
                score = 90;
            } else if (/^Empty[A-Za-z0-9_]*Latent(Image)?$/i.test(cls) && 'batch_size' in ins) {
                key = 'batch_size';
                score = 70;
            } else if (/latent/i.test(hay) && /batch|批次/.test(hay)) {
                key = ['batch_size', 'amount', 'batch_count', 'num_batches', 'count'].filter(function (k) { return k in ins; })[0] || null;
                score = 60;
            } else if (/生成批次|批次数量|批次大小|批量大小/.test(title) && /batch|amount|count|num/i.test(Object.keys(ins).join(' '))) {
                key = ['batch_size', 'amount', 'batch_count', 'num_batches', 'count'].filter(function (k) { return k in ins; })[0] || null;
                score = 50;
            }
            if (!key) return;
            var target = resolveBatchNumberInput(api, id, key);
            if (!target) return;
            target.cls = cls;
            target.title = title;
            target.score = score;
            out.push(target);
        });
        out.sort(function (a, b) {
            if (b.score !== a.score) return b.score - a.score;
            return String(a.nodeId).localeCompare(String(b.nodeId));
        });
        return out;
    }

    // 高清 / 放大类工作流不需要遮罩画笔：按工作流名关键词判断
    function isNoMaskWorkflow(name) {
        return /高清|放大/.test(String(name || ''));
    }

    // 选中某个工作流：读文件 -> 转 API -> 填充“替换图片节点”下拉
    function selectWorkflow(name, tabOverride) {
        state.wfName = name;
        var ownerTab = tabOverride || activeTabName();
        // 记录每个标签页各自当前载入的工作流名，运行时用它判断这次要提交的是哪一套
        state.wfNameByTab = state.wfNameByTab || { workflow: null, livepaint: null };
        state.wfNameByTab[ownerTab] = name;
        var path = state.wfDir.replace(/[\\/]+$/, '') + '/' + name;
        var text = window.PS.fsReadText(path);
        if (!text) { log('读取工作流失败：' + path, 'err'); return; }
        var graph;
        try { graph = JSON.parse(text); } catch (e) { log('工作流 JSON 解析失败：' + name, 'err'); return; }
        state.graph = graph; // 供运行时结合 schema 重新转换
        var ctx = window.Graph2API.convert(graph);
        var primary = window.Graph2API.primarySave(ctx);
        var sources = window.Graph2API.imageSourcesOf(ctx, primary) || [];
        state.ctx = ctx;

        // 自动检测需要遮罩输入的工作流（MASK 输入接在 LoadImage 类节点的 MASK 输出上）
        // 高清 / 放大类工作流不需要涂抹遮罩：命中关键词即整块隐藏遮罩画笔，且不接入遮罩
        var noMaskWf = isNoMaskWorkflow(name);
        maskState.targets = noMaskWf ? [] : detectMaskTargets(ctx.api, ctx.nodes);
        var maskArea = $('maskBrushArea');
        if (maskArea) maskArea.style.display = (!noMaskWf && maskState.targets.length) ? 'block' : 'none';
        if (noMaskWf && maskArea) {
            log('→ 工作流「' + name.replace(/\.json$/i, '') + '」属于高清/放大类，已隐藏遮罩画笔', 'info');
        } else if (maskState.targets.length) {
            log('→ 检测到遮罩输入 ' + maskState.targets.length + ' 处，已显示遮罩画笔', 'info');
        }

        // 批量任务：仅本地工作流的高清/放大类工作流显示
        updateBatchArea(ownerTab);

        // 重绘 / 洗图类工作流：显示“重绘幅度”，并回填该工作流自己的数值
        var dnArea = $('denoiseArea');
        var dnTargets = [];
        if (isDenoiseWorkflow(name) && ownerTab !== 'livepaint') {
            dnTargets = findDenoiseTargets(ctx.api);
        }
        state.denoiseTargets = dnTargets;
        state.denoiseWf = name;
        if (dnArea) dnArea.style.display = dnTargets.length ? 'block' : 'none';
        if (dnTargets.length) {
            var dnFirst = dnTargets[0];
            var savedDn = null;
            try { savedDn = localStorage.getItem(denoiseStoreKey(name)); } catch (eD) {}
            var dnSavedVal = (savedDn === null || savedDn === '') ? null : parseFloat(savedDn);
            setDenoiseUI(dnSavedVal === null || isNaN(dnSavedVal) ? dnFirst.value : dnSavedVal);
            var dnInfo = $('denoiseNodeInfo');
            if (dnInfo) {
                dnInfo.textContent = '节点 ' + dnFirst.nodeId + '（' + (dnFirst.cls || dnFirst.key) + '）';
                dnInfo.title = '重绘幅度会写入节点 ' + dnFirst.nodeId + ' 的 ' + dnFirst.key +
                    (dnFirst.direct ? '' : '（由节点 ' + dnFirst.via + ' 的 denoise 连线指向）');
            }
            log('→ 检测到降噪参数（节点 ' + dnFirst.nodeId + ' ' + (dnFirst.cls || '') + '.' + dnFirst.key +
                ' = ' + dnFirst.value + '），已显示「重绘幅度」', 'info');
        } else if (isDenoiseWorkflow(name) && ownerTab !== 'livepaint') {
            log('⚠ 该工作流未找到降噪（denoise）参数，已隐藏「重绘幅度」', 'warn');
        }

        // 生成批次：仅本地工作流，检测 RepeatLatentBatch / batch_size 等节点
        var gbArea = $('genBatchArea');
        var gbTargets = ownerTab === 'livepaint' ? [] : findBatchCountTargets(ctx.api);
        state.genBatchTargets = gbTargets;
        state.genBatchWf = name;
        if (gbArea) gbArea.style.display = gbTargets.length ? 'block' : 'none';
        if (gbTargets.length) {
            var gbFirst = gbTargets[0];
            var savedBatch = null;
            try { savedBatch = localStorage.getItem(genBatchStoreKey(name)); } catch (eGb) {}
            setGenBatchUI((savedBatch === null || savedBatch === '') ? gbFirst.value : savedBatch);
            var gbInfo = $('genBatchNodeInfo');
            if (gbInfo) {
                gbInfo.textContent = '节点 ' + gbFirst.nodeId + '（' + (gbFirst.cls || gbFirst.key) + '）';
                gbInfo.title = '生成批次写入节点 ' + gbFirst.nodeId + ' 的 ' + gbFirst.key +
                    (gbFirst.direct ? '' : '（由节点 ' + gbFirst.via + ' 的 ' + gbFirst.viaKey + ' 连线指向）');
            }
            log('→ 检测到生成批次参数（节点 ' + gbFirst.nodeId + ' ' + (gbFirst.cls || '') + '.' + gbFirst.key +
                ' = ' + gbFirst.value + '），已显示「生成批次」', 'info');
        }

        // 填充“替换图片节点”下拉
        var sel = $('overrideSel');
        var autoLabel = '自动（跟随主输出，将替换节点 ' +
            (sources.length ? sources.join(',') : (ctx.loadNodes.length ? '首个图片节点 ' + ctx.loadNodes[0] : '无') ) + '）';
        sel.innerHTML = '<option value="auto">' + autoLabel + '</option>' +
                        '<option value="all">全部图片节点</option>';
        ctx.loadNodes.forEach(function (id) {
            var node = ctx.nodes.filter(function (n) { return String(n.id) === id; })[0];
            var fname = (node && node.widgets_values && node.widgets_values[0]) || '';
            var opt = document.createElement('option');
            opt.value = id;
            opt.textContent = '仅替换节点 ' + id + '（当前图: ' + fname + '）';
            sel.appendChild(opt);
        });

        // 填充“提示词写入节点”下拉（CLIPTextEncode 候选）
        var psel = $('promptSel');
        var allP = window.Graph2API.listPromptNodes(ctx);
        var prompts = window.Graph2API.promptSourcesOf(ctx, primary);
        var fallbackP = prompts.length ? prompts.join(',') : (allP.length ? '首个提示词节点 ' + allP[0] : '无');
        var autoLabel = '自动（跟随主输出，将写入提示词节点 ' + fallbackP + '）';
        psel.innerHTML = '<option value="auto">' + autoLabel + '</option>';
        allP.forEach(function (id) {
            var node = ctx.nodes.filter(function (n) { return String(n.id) === id; })[0];
            var t = (node && node.widgets_values && node.widgets_values[0]) || '';
            var preview = (typeof t === 'string' ? t : String(t)).replace(/\s+/g, ' ').slice(0, 12);
            var opt = document.createElement('option');
            opt.value = id;
            opt.textContent = '仅写入节点 ' + id + '（当前: ' + (preview || '空') + '）';
            psel.appendChild(opt);
        });
        // 保持当前工作流自己的节点选择：读取该工作流的记忆值，没有则回“自动”
        var wantPrompt = loadPromptSel(name);
        if (wantPrompt && wantPrompt !== 'auto' &&
            [].slice.call(psel.options).some(function (o) { return o.value === wantPrompt; })) {
            psel.value = wantPrompt;
        } else {
            psel.value = 'auto';
        }
        // 自定义节点 ID 输入框：恢复该工作流上次填写的值（没有则清空）
        var pcEl = $('promptNodeCustom');
        if (pcEl) pcEl.value = loadPromptCustom(name);
        log('✓ 已加载内置工作流「' + name.replace(/\.json$/i, '') + '」（主输出节点 ' + (primary || '-') + '，图片节点 ' + (ctx.loadNodes || []).join(',') + '）', 'ok');

        // 提示词输入框（仅本地工作流标签页）：启动后首次加载填默认提示词；之后切换工作流时恢复该工作流上次的提示词（没有则用默认）
        // suppressPromptReset：标签页切回时的重载不动提示词，避免把刚恢复的内容覆盖掉
        if (activeTabName() === 'workflow') {
            var ptextEl = $('promptText');
            if (ptextEl && !state.suppressPromptReset) {
                if (!state.promptInitDone) {
                    var defPrompt0 = defaultPromptOf(ctx, primary, currentPromptNodeId());
                    ptextEl.value = defPrompt0;
                    state.promptInitDone = true;
                    if (defPrompt0) log('→ 已显示工作流默认提示词（' + defPrompt0.replace(/\s+/g, ' ').slice(0, 20) + '…）', 'info');
                } else if (state.promptWf !== name) {
                    var memo = state.promptByWf ? state.promptByWf[name] : null;
                    if (typeof memo === 'string' && memo !== '') {
                        ptextEl.value = memo;
                        log('→ 已恢复该工作流上次的提示词', 'info');
                    } else {
                        var defPrompt = defaultPromptOf(ctx, primary, currentPromptNodeId());
                        ptextEl.value = defPrompt;
                        if (defPrompt) log('→ 已显示工作流默认提示词（' + defPrompt.replace(/\s+/g, ' ').slice(0, 20) + '…）', 'info');
                    }
                }
                state.promptWf = name;
            } else if (ptextEl) {
                state.promptWf = name;
            }
            // 无提示词节点、或提示词由上游节点（反推提示词等）自动提供时：整块隐藏提示词输入功能
            if (ptextEl) {
                var hasPromptNode = false;
                try { hasPromptNode = (window.Graph2API.listPromptNodes(ctx) || []).length > 0; } catch (eP) {}
                var autoPrompt = hasPromptNode && promptUpstreamLinked(ctx, primary);
                var pblock = $('promptBlock');
                if (!hasPromptNode || autoPrompt) {
                    ptextEl.value = '';
                    ptextEl.disabled = true;
                    if (pblock) pblock.style.display = 'none';
                    if (autoPrompt) log('→ 检测到提示词由反推/上游节点生成，已隐藏提示词输入', 'info');
                } else {
                    ptextEl.disabled = false;
                    ptextEl.placeholder = '需要提示词的工作流，在此输入提示词；留空则用工作流自带的提示词';
                    if (pblock) pblock.style.display = '';
                }
            }
            state.localWfName = name;
        }

        // 相机位置：检测到 Multiangle Camera 节点时显示机位窗口
        var cam = detectCameraNode(ctx);
        state.cameraNode = cam ? cam.id : null;
        var camArea = $('cameraArea');
        if (camArea) {
            if (cam) {
                state.localWfName = name;
                camArea.style.display = 'block';
                var savedCam = null;
                try { savedCam = JSON.parse(localStorage.getItem(cameraStoreKey()) || 'null'); } catch (eC) {}
                // 记忆值必须是该节点合法范围内的原始值，否则丢弃，直接用工作流节点里的值
                if (savedCam && !(camValInRange(savedCam.horizontal, 'horizontal') &&
                    camValInRange(savedCam.vertical, 'vertical') && camValInRange(savedCam.zoom, 'zoom'))) {
                    savedCam = null;
                }
                applyCameraUI(savedCam || { horizontal: cam.horizontal, vertical: cam.vertical, zoom: cam.zoom }, false);
                log('→ 检测到相机节点 ' + cam.id + '，已显示相机位置调整', 'info');
            } else {
                camArea.style.display = 'none';
            }
        }

        // 取图来源：优先用该工作流上次的选择；没有记忆才按有无图片节点自动判断
        var sourceSel = $('source');
        var savedSource = loadSource(name);
        var SOURCE_VALS = ['active_layer', 'active_document', 'selected_area', 'none'];
        if (savedSource && SOURCE_VALS.indexOf(savedSource) >= 0) {
            sourceSel.value = savedSource;
            log('→ 已恢复该工作流上次的取图来源：' + sourceSel.options[sourceSel.selectedIndex].textContent, 'info');
        } else if (ctx.loadNodes && ctx.loadNodes.length) {
            // 有图片加载节点（LoadImage/Painter）→ 活动图层
            sourceSel.value = 'active_layer';
            log('→ 工作流有图片加载节点，自动选择"活动图层"', 'info');
        } else if (ctx.painterNodes && ctx.painterNodes.length) {
            // 只有画布节点但没有图片加载节点 → 不取图（画布直接联动）
            sourceSel.value = 'none';
            log('→ 工作流只有画布节点，自动选择"不取图"（画布直接联动）', 'info');
        } else {
            sourceSel.value = 'none';
            log('→ 工作流无图片加载节点，自动选择"不取图"', 'info');
        }

        // 动态生成参考图输入行（跳过第 1 个 LoadImage 节点，由"取图来源"控制）
        var refBlock = $('refImagesBlock');
        var refList = $('refImagesList');
        refList.innerHTML = '';
        state.refImages = [];
        if (ctx.loadNodes && ctx.loadNodes.length > 1) {
            refBlock.style.display = 'block';
            // 跳过第 1 个节点（主图），从第 2 个开始作为参考图
            var refNodes = ctx.loadNodes.slice(1);
            refNodes.forEach(function (nid, idx) {
                var row = document.createElement('div');
                row.className = 'ref-img-row';
                row.innerHTML =
                    '<div class="ref-img-header">' +
                    '<img class="ref-thumb" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" style="background:' + currentThemeColors.bg + ';border:1px solid ' + currentThemeColors.border + ';">' +
                    '<div class="ref-img-info">' +
                    '<label>参考图' + (idx + 2) + '（节点 ' + nid + '）</label>' +
                    '<div class="ref-row">' +
                    '<select class="ref-layer-sel"><option value="">-- 选择图层 --</option></select>' +
                    '<button class="btn small ref-pick" data-id="' + nid + '" data-idx="' + idx + '">选择文件</button>' +
                    '<button class="btn small ref-clear" data-idx="' + idx + '">清除</button>' +
                    '</div>' +
                    '</div>' +
                    '</div>';
                refList.appendChild(row);
                state.refImages.push({ nodeId: nid, src: null, file: null, layerName: null, thumb: null });
            });
            // 绑定选择文件按钮
            refList.querySelectorAll('.ref-pick').forEach(function (btn) {
                btn.onclick = async function () {
                    var idx = parseInt(this.dataset.idx);
                    try {
                        var file = await psCmd('pick_file');
                        if (file) {
                            state.refImages[idx].file = file;
                            state.refImages[idx].src = 'paste_file';
                            state.refImages[idx].fileName = file.split(/[\\/]/).pop();
                            // 选择文件时自动清除图层选择
                            state.refImages[idx].layerName = null;
                            this.closest('.ref-img-row').querySelector('.ref-layer-sel').value = '';
                            updateRefBtnText(this);
                            log('→ 参考图' + (idx + 1) + '已选择: ' + file, 'info');
                            // 生成缩略图
                            var b64 = window.PS.fsReadB64(file);
                            if (b64) {
                                var thumb = this.closest('.ref-img-row').querySelector('.ref-thumb');
                                thumb.src = 'data:image/png;base64,' + b64;
                            }
                        }
                    } catch (e) { log('选择文件失败: ' + e.message, 'err'); }
                };
            });
            // 绑定清除按钮
            refList.querySelectorAll('.ref-clear').forEach(function (btn) {
                btn.onclick = function () {
                    var idx = parseInt(this.dataset.idx);
                    state.refImages[idx].src = null;
                    state.refImages[idx].file = null;
                    state.refImages[idx].layerName = null;
                    var row = this.closest('.ref-img-row');
                    row.querySelector('.ref-thumb').src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                    row.querySelector('.ref-layer-sel').value = '';
                    row.querySelector('.ref-pick').textContent = '选择文件';
                    log('→ 参考图' + (idx + 1) + '已清除', 'info');
                };
            });
            // 自动获取图层列表并填充所有参考图的图层下拉框
            (async function fillLayers() {
                try {
                    var ret = await psCmd('get_layers');
                    var layers = String(ret || '').split('|').filter(function (l) { return l; });
                    refList.querySelectorAll('.ref-layer-sel').forEach(function (sel) {
                        layers.forEach(function (ln) {
                            var opt = document.createElement('option');
                            opt.value = ln;
                            opt.textContent = ln;
                            sel.appendChild(opt);
                        });
                    });
                } catch (e) { log('获取图层列表失败: ' + (e && e.message ? e.message : e), 'err'); }
            })();
            // 绑定图层下拉框选择
            refList.querySelectorAll('.ref-layer-sel').forEach(function (sel, idx) {
                // 点击下拉框时刷新图层列表
                sel.addEventListener('mousedown', async function (e) {
                    try {
                        var ret = await psCmd('get_layers');
                        var layers = String(ret || '').split('|').filter(function (l) { return l; });
                        var currentVal = sel.value;
                        sel.innerHTML = '<option value="">-- 选择图层 --</option>';
                        layers.forEach(function (ln) {
                            var opt = document.createElement('option');
                            opt.value = ln;
                            opt.textContent = ln;
                            sel.appendChild(opt);
                        });
                        sel.value = currentVal;
                    } catch (err) {}
                });
                sel.onchange = async function () {
                    if (!this.value) return;
                    var row = this.closest('.ref-img-row');
                    state.refImages[idx].layerName = this.value;
                    state.refImages[idx].src = 'choose_layer';
                    // 选择图层时自动清除文件选择
                    state.refImages[idx].file = null;
                    state.refImages[idx].fileName = null;
                    row.querySelector('.ref-pick').textContent = '选择文件';
                    log('→ 参考图' + (idx + 1) + '已选择图层: ' + this.value, 'info');
                    // 生成缩略图
                    try {
                        var tempPath = await psCmd('temp');
                        var thumbFile = tempPath + '/ps_ref_thumb_' + Date.now() + '_' + idx + '.jpg';
                        await psCmd('capture_layer', this.value, thumbFile);
                        var b64 = window.PS.fsReadB64(thumbFile);
                        if (b64) {
                            var thumb = row.querySelector('.ref-thumb');
                            if (thumb) thumb.src = 'data:image/png;base64,' + b64;
                        }
                    } catch (e) { log('生成缩略图失败: ' + (e && e.message ? e.message : e), 'err'); }
                };
            });
        } else {
            refBlock.style.display = 'none';
        }

        // 动态生成参考视频输入行
        var vRefBlock = $('refVideosBlock');
        var vRefList = $('refVideosList');
        vRefList.innerHTML = '';
        state.refVideos = [];
        if (ctx.videoLoadNodes && ctx.videoLoadNodes.length) {
            vRefBlock.style.display = 'block';
            ctx.videoLoadNodes.forEach(function (nid, idx) {
                var row = document.createElement('div');
                row.className = 'ref-img-row';
                row.innerHTML =
                    '<div class="ref-img-header">' +
                    '<div class="ref-thumb vref-thumb" style="border:1px solid ' + currentThemeColors.border + ';background:' + currentThemeColors.bg + ';"><svg width="24" height="24" viewBox="0 0 24 24" fill="' + currentThemeColors.textDim + '"><path d="M8 5v14l11-7z"/></svg></div>' +
                    '<div class="ref-img-info">' +
                    '<label>视频' + (idx + 1) + '（节点 ' + nid + '）</label>' +
                    '<div class="ref-row">' +
                    '<button class="btn small vref-pick" data-id="' + nid + '" data-idx="' + idx + '">选择视频文件</button>' +
                    '<button class="btn small vref-clear" data-idx="' + idx + '">清除</button>' +
                    '</div>' +
                    '</div>' +
                    '</div>';
                vRefList.appendChild(row);
                state.refVideos.push({ nodeId: nid, file: null, thumb: null });
            });
            // 绑定选择视频文件按钮
            vRefList.querySelectorAll('.vref-pick').forEach(function (btn) {
                btn.onclick = async function () {
                    var idx = parseInt(this.dataset.idx);
                    try {
                        var file = await psCmd('pick_video');
                        if (file) {
                            state.refVideos[idx].file = file;
                            state.refVideos[idx].fileName = file.split(/[\\/]/).pop();
                            updateVideoBtnText(this);
                            // 设置视频缩略图：用 ffmpeg 截第一帧为 jpeg，再用 img 显示
                            var thumb = this.closest('.ref-img-row').querySelector('.vref-thumb');
                            if (thumb) {
                                thumb.innerHTML = '';
                                thumb.style.display = 'flex';
                                // 查找 ffmpeg 可执行文件
                                function findFfmpeg() {
                                    var fs = require('fs');
                                    var path = require('path');
                                    var comfyDir = ($('comfyDir').value || '').trim();
                                    var candidates = [];
                                    // 1) 系统 PATH
                                    candidates.push('ffmpeg');
                                    // 2) ComfyUI 自带 imageio_ffmpeg（兼容 python / python_embeded 两种目录结构）
                                    if (comfyDir) {
                                        var base = comfyDir.replace(/[\\/]+$/, '');
                                        ['python', 'python_embeded'].forEach(function(pyDir) {
                                            var binDir = path.join(base, pyDir, 'Lib', 'site-packages', 'imageio_ffmpeg', 'binaries');
                                            try {
                                                if (fs.existsSync(binDir)) {
                                                    fs.readdirSync(binDir).forEach(function(f) {
                                                        if (/^ffmpeg.*\.exe$/i.test(f)) candidates.push(path.join(binDir, f));
                                                    });
                                                }
                                            } catch(e) {}
                                        });
                                    }
                                    return candidates;
                                }
                                var os = require('os');
                                var outJpg = require('path').join(os.tmpdir(), 'vthumb_' + Date.now() + '.jpg');
                                var ffmpegCandidates = findFfmpeg();
                                var { execFile } = require('child_process');
                                function tryNextFfmpeg(i) {
                                    if (i >= ffmpegCandidates.length) {
                                        // ffmpeg 都找不到，回退显示播放按钮
                                        thumb.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="' + currentThemeColors.textDim + '"><path d="M8 5v14l11-7z"/></svg>';
                                        return;
                                    }
                                    var ff = ffmpegCandidates[i];
                                    var args = ['-ss', '0.1', '-i', file, '-vframes', '1', '-q:v', '2', '-y', outJpg];
                                    execFile(ff, args, { windowsHide: true, timeout: 15000 }, function(err) {
                                        if (err || !require('fs').existsSync(outJpg)) { tryNextFfmpeg(i + 1); return; }
                                        var img = document.createElement('img');
                                        img.src = 'file:///' + outJpg.replace(/\\/g, '/');
                                        img.style.cssText = 'width:60px;height:60px;object-fit:cover;border-radius:4px;display:block;';
                                        thumb.innerHTML = '';
                                        thumb.style.display = 'block';
                                        thumb.appendChild(img);
                                    });
                                }
                                tryNextFfmpeg(0);
                            }
                            log('→ 参考视频' + (idx + 1) + '已选择: ' + file, 'info');
                        }
                    } catch (e) { log('选择视频失败: ' + (e && e.message ? e.message : e), 'err'); }
                };
            });
            // 绑定清除参考视频按钮
            vRefList.querySelectorAll('.vref-clear').forEach(function (btn) {
                btn.onclick = function () {
                    var idx = parseInt(this.dataset.idx);
                    state.refVideos[idx].file = null;
                    this.closest('.ref-row').querySelector('.vref-pick').textContent = '选择视频文件';
                    var thumb = this.closest('.ref-img-row').querySelector('.vref-thumb');
                    if (thumb) { thumb.style.display = ''; thumb.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="' + currentThemeColors.textDim + '"><path d="M8 5v14l11-7z"/></svg>'; }
                    log('→ 参考视频' + (idx + 1) + '已清除', 'info');
                };
            });
        } else {
            vRefBlock.style.display = 'none';
        }

        // 更新所有视频按钮的文本（根据按钮宽度动态截断文件名）
        window.updateVideoBtnText = function(btn) {
            if (!btn) {
                document.querySelectorAll('.vref-pick').forEach(updateVideoBtnText);
                return;
            }
            var idx = parseInt(btn.dataset.idx);
            var rv = state.refVideos && state.refVideos[idx];
            if (!rv || !rv.fileName) {
                btn.textContent = '选择视频文件';
                return;
            }
            // 根据按钮宽度计算可显示字符数（每个字符约 7px）
            var btnWidth = btn.offsetWidth;
            var prefix = '已选: ';
            var maxChars = Math.floor((btnWidth - 20) / 7) - prefix.length;
            if (maxChars < 5) maxChars = 5;
            if (rv.fileName.length > maxChars) {
                btn.textContent = prefix + rv.fileName.substring(0, maxChars - 3) + '...';
            } else {
                btn.textContent = prefix + rv.fileName;
            }
        };

        // 更新所有参考图按钮的文本（根据按钮宽度动态截断文件名）
        window.updateRefBtnText = function(btn) {
            if (!btn) {
                document.querySelectorAll('.ref-pick').forEach(updateRefBtnText);
                return;
            }
            var idx = parseInt(btn.dataset.idx);
            var ri = state.refImages && state.refImages[idx];
            if (!ri || !ri.fileName) {
                btn.textContent = '选择文件';
                return;
            }
            // 根据按钮宽度计算可显示字符数（每个字符约 7px）
            var btnWidth = btn.offsetWidth;
            var prefix = '已选: ';
            var maxChars = Math.floor((btnWidth - 20) / 7) - prefix.length;
            if (maxChars < 5) maxChars = 5;
            if (ri.fileName.length > maxChars) {
                btn.textContent = prefix + ri.fileName.substring(0, maxChars - 3) + '...';
            } else {
                btn.textContent = prefix + ri.fileName;
            }
        };

        // 窗口 resize 时更新所有按钮文本
        window.addEventListener('resize', function() {
            if (state.refVideos) window.updateVideoBtnText();
            if (state.refImages) window.updateRefBtnText();
        });

        // 动态生成分辨率选择器
        var resBlock = $('resolutionBlock');
        var aspectSel = $('aspectRatioSel');
        var megaSel = $('megapixelsSel');
        aspectSel.innerHTML = '';
        megaSel.innerHTML = '';
        state.resolutionNode = null;
        if (ctx.resolutionNodes && ctx.resolutionNodes.length) {
            resBlock.style.display = 'block';
            state.resolutionNode = ctx.resolutionNodes[0];
            // 从工作流节点中获取当前值
            var resNode = (ctx.nodes || []).filter(function (n) { return String(n.id) === state.resolutionNode; })[0];
            if (resNode && resNode.widgets_values) {
                var wv = resNode.widgets_values;
                // 宽高比选项（与 ComfyUI ResolutionSelector 节点一致）
                var aspectRatios = ['1:1 (Square)', '2:3 (Portrait Photo)', '3:2 (Photo)', '3:4 (Portrait Standard)', '4:3 (Standard)', '9:16 (Portrait Widescreen)', '16:9 (Widescreen)', '21:9 (Ultrawide)'];
                // 读取该工作流自己保存的分辨率设置（没有则用工作流节点当前值）
                var savedRes = loadResolution(name) || {};
                var savedAspect = aspectRatios.indexOf(savedRes.aspect) >= 0 ? savedRes.aspect : null;
                aspectRatios.forEach(function (ar) {
                    var opt = document.createElement('option');
                    opt.value = ar;
                    opt.textContent = ar;
                    // 优先用该工作流保存的值，没有才用工作流当前值
                    if (savedAspect === ar) opt.selected = true;
                    else if (!savedAspect && wv[0] === ar) opt.selected = true;
                    aspectSel.appendChild(opt);
                });
                // 百万像素选项
                var megapixels = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.2, 1.5, 2.0];
                var savedMega = savedRes.megapixels === undefined || savedRes.megapixels === null || savedRes.megapixels === '' ? null : parseFloat(savedRes.megapixels);
                if (savedMega !== null && (isNaN(savedMega) || !megapixels.some(function (mp) { return Math.abs(savedMega - mp) < 0.01; }))) savedMega = null;
                megapixels.forEach(function (mp) {
                    var opt = document.createElement('option');
                    opt.value = mp;
                    opt.textContent = mp + ' MP';
                    // 优先用该工作流保存的值，没有才用工作流当前值
                    if (savedMega !== null && Math.abs(savedMega - mp) < 0.01) opt.selected = true;
                    else if (savedMega === null && Math.abs(wv[1] - mp) < 0.01) opt.selected = true;
                    megaSel.appendChild(opt);
                });
                // 绑定 change 事件：按工作流保存分辨率设置
                var saveResForWf = function () { saveResolution(name, aspectSel.value, megaSel.value); };
                aspectSel.onchange = saveResForWf;
                megaSel.onchange = saveResForWf;
            }
        } else {
            resBlock.style.display = 'none';
        }

        // 画布按钮：仅工作流有 PainterNode 时显示
        var canvasBtnArea = $('canvasBtnArea');
        if (canvasBtnArea) {
            if (ctx.painterNodes && ctx.painterNodes.length) {
                canvasBtnArea.style.display = 'block';
                state.painterNode = ctx.painterNodes[0];
            } else {
                canvasBtnArea.style.display = 'none';
                state.painterNode = null;
            }
        }

        // 外补画板参数：仅工作流有 ImagePadForOutpaint 节点时显示
        var outpaintArea = $('outpaintArea');
        if (outpaintArea) {
            var outpaintNode = null;
            for (var nid in ctx.api) {
                if (ctx.api[nid] && ctx.api[nid].class_type === 'ImagePadForOutpaint') {
                    outpaintNode = nid;
                    break;
                }
            }
            if (outpaintNode) {
                outpaintArea.style.display = 'block';
                state.outpaintNode = outpaintNode;
                // 不读取节点的参数，使用插件默认值
                $('outpaintLeft').value = 0;
                $('outpaintTop').value = 0;
                $('outpaintRight').value = 0;
                $('outpaintBottom').value = 0;
                $('outpaintFeather').value = 40;
                // 自动设置取图和结果回写模式
                $('source').value = 'selected_area';
                $('importMode').value = 'new_layer';
                // 显示扩图工作流说明
                var outpaintHint = $('outpaintHint');
                if (outpaintHint) outpaintHint.style.display = 'block';
            } else {
                outpaintArea.style.display = 'none';
                state.outpaintNode = null;
                // 隐藏扩图工作流说明
                var outpaintHint2 = $('outpaintHint');
                if (outpaintHint2) outpaintHint2.style.display = 'none';
            }
        }

        // 图像缩放参数：仅工作流有 ImageResize+ 节点时显示
        var imgResizeArea = $('imgResizeArea');
        if (imgResizeArea) {
            // 找到最终预览图像/保存图像节点直接读取的那个 ImageResize+ 节点
            var resizeNode = detectResizeNodeId(ctx.api);

            // 图像缩放区域与节点 ID 按标签页分开记录：本地工作流只看本地工作流，实时绘画只看实时绘画
            var sizeTab = tabOverride || ((activeTabName() === 'livepaint') ? 'livepaint' : 'workflow');
            state.imgResizeNodeByTab = state.imgResizeNodeByTab || { workflow: null, livepaint: null };
            var liveResizeArea = $('liveImgResizeArea');
            if (resizeNode) {
                state.imgResizeNodeByTab[sizeTab] = resizeNode;
                if (sizeTab === 'livepaint') {
                    if (liveResizeArea) liveResizeArea.style.display = 'block';
                } else {
                    imgResizeArea.style.display = 'block';
                }
                // 两个标签页规则一致：都跟随 PS 当前画布宽高；但只回填当前标签页自己的输入框，互不覆盖
                psCmd('doc_size').then(function (sizeStr) {
                    // psCmd 已经去掉了 "OK::" 前缀，返回 "画布宽x画布高|图层..."
                    var size = parseDocSize(sizeStr);
                    if (size) setResizeSize(size.w, size.h, sizeTab);
                }).catch(function () {
                    // 获取失败，使用节点的参数
                    var rNode = ctx.api[resizeNode];
                    if (rNode.inputs) {
                        setResizeSize(
                            rNode.inputs.width !== undefined ? rNode.inputs.width : '1024',
                            rNode.inputs.height !== undefined ? rNode.inputs.height : '1024',
                            sizeTab
                        );
                    }
                });
            } else {
                state.imgResizeNodeByTab[sizeTab] = null;
                if (sizeTab === 'livepaint') {
                    if (liveResizeArea) liveResizeArea.style.display = 'none';
                } else {
                    imgResizeArea.style.display = 'none';
                }
            }
        }
    }

    // 实时监听 PS 文档尺寸变化，自动更新图像缩放的宽高和外补画板
    var lastDocSize = '';
    setInterval(async function () {
        // 生成中不轮询，避免与捕获/回写抢占 PS 造成卡顿
        if (state.promptId) return;
        var activeTab = activeTabName();
        // 实时绘画标签页：只要图像缩放区域可见也轮询
        var outpaintArea = $('outpaintArea');
        var imgResizeArea = $('imgResizeArea');
        var liveResizeArea = $('liveImgResizeArea');
        var liveNeed = (activeTab === 'livepaint') &&
                       liveResizeArea && liveResizeArea.style.display !== 'none';
        if (activeTab !== 'workflow' && !liveNeed) return;
        // 如果外补画板和图像缩放区域都不可见，不轮询
        var needPoll = (outpaintArea && outpaintArea.style.display !== 'none') ||
                       (imgResizeArea && imgResizeArea.style.display !== 'none') ||
                       liveNeed;
        if (!needPoll) return;
        try {
            var sizeStr = await psCmd('doc_size');
            // psCmd 已经去掉了 "OK::" 前缀，返回格式: "画布宽x画布高|图层Xx图层Yx图层宽x图层高"
            if (sizeStr && sizeStr.indexOf('|') > 0) {
                var parts = sizeStr.split('|');
                var canvasSize = parts[0].split('x');
                var layerPos = parts[1].split('x');
                if (canvasSize.length === 2 && layerPos.length === 4) {
                    var canvasW = parseInt(canvasSize[0]);
                    var canvasH = parseInt(canvasSize[1]);
                    var layerX = parseInt(layerPos[0]);
                    var layerY = parseInt(layerPos[1]);
                    var layerW = parseInt(layerPos[2]);
                    var layerH = parseInt(layerPos[3]);
                    // 更新图像缩放的宽高（两个标签页规则一致，都跟随画布；但只写当前标签页，互不覆盖）
                    setResizeSize(canvasW, canvasH, activeTab === 'livepaint' ? 'livepaint' : 'workflow');
                    // 计算外补画板的数值（仅在外补画板区域可见时更新；用户正在输入时不覆盖）
                    if (outpaintArea && outpaintArea.style.display !== 'none' && !outpaintInputFocused()) {
                        // 左补 = 图像左上角 X 相对于画布左边的距离
                        // 右补 = 画布宽度 - (图像左上角 X + 图像宽度)
                        // 上补 = 图像左上角 Y 相对于画布上边的距离
                        // 下补 = 画布高度 - (图像左上角 Y + 图像高度)
                        $('outpaintLeft').value = Math.max(0, layerX);
                        $('outpaintRight').value = Math.max(0, canvasW - (layerX + layerW));
                        $('outpaintTop').value = Math.max(0, layerY);
                        $('outpaintBottom').value = Math.max(0, canvasH - (layerY + layerH));
                    }
                }
            }
        } catch (e) {}
    }, 2000);

    // 工作流下拉切换：先把当前工作流的提示词记到该工作流名下，再加载新工作流（新工作流会恢复自己的提示词）
    $('wfSel').onchange = function () {
        if (this.value) {
            if (activeTabName() === 'workflow') {
                var prev = state.localWfName || state.wfName;
                if (prev) {
                    state.promptByWf = state.promptByWf || {};
                    state.promptByWf[prev] = $('promptText').value;
                }
            }
            selectWorkflow(this.value, 'workflow');
        }
    };

    // 相机位置：滑杆与可编辑数值框双向同步，并持久保存；重置回到正面平视
    ['camHorizontal', 'camVertical', 'camZoom'].forEach(function (id) {
        var el = $(id);
        if (!el) return;
        el.addEventListener('input', function () { applyCameraUI(readCameraUI(), true); });
        el.addEventListener('change', function () { applyCameraUI(readCameraUI(), true); });
    });
    [['horizontal', 'camHorizontal', 'camHorizontalVal'],
     ['vertical', 'camVertical', 'camVerticalVal'],
     ['zoom', 'camZoom', 'camZoomVal']].forEach(function (t) {
        var numEl = $(t[2]);
        if (!numEl) return;
        // 只在提交（回车/失焦/change）时同步，避免边打字边被重新格式化
        numEl.addEventListener('change', function () { commitCameraNumber(t[0], t[1], t[2]); });
        numEl.addEventListener('blur', function () { commitCameraNumber(t[0], t[1], t[2]); });
        numEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { commitCameraNumber(t[0], t[1], t[2]); numEl.blur(); }
        });
    });
    if ($('cameraReset')) {
        $('cameraReset').onclick = function () {
            applyCameraUI({ horizontal: 0, vertical: 0, zoom: 5 }, true);
            log('→ 相机位置已重置（正面平视，距离 5.0）', 'info');
        };
    }

    // 清除自定义提示词节点 ID（清空后立即保存，重启不再恢复）
    $('btnClearPromptCustom').onclick = function () {
        $('promptNodeCustom').value = '';
        savePromptCustom(state.localWfName || state.wfName, '');
        saveSettings();
        syncPromptTextFromSelectedNode();
        log('已清空自定义提示词节点 ID', 'info');
    };

    // 记事本编辑：解决 CEP 面板 IME 输入法不跟随光标问题
    $('btnEditPrompt').onclick = async function () {
        try {
            var tempPath = await psCmd('temp');
            if (!tempPath) return;
            var editFile = tempPath + '/comfyui_prompt_edit.txt';
            // 用 Node fs 写入当前提示词（UTF-8）
            var fs = require('fs');
            fs.writeFileSync(editFile, $('promptText').value || '', 'utf8');
            // 直接用 Node child_process 启动记事本（CEP 已开 --enable-nodejs）
            var { exec } = require('child_process');
            exec('notepad.exe "' + editFile + '"');
            log('→ 已用记事本打开提示词，编辑保存后切回面板自动读回', 'info');
            // 轮询检测文件变化
            var lastContent = $('promptText').value;
            var pollTimer = setInterval(function () {
                try {
                    var text = fs.readFileSync(editFile, 'utf8');
                    if (text !== lastContent) {
                        lastContent = text;
                        $('promptText').value = text;
                        log('✓ 已从记事本读回提示词（' + text.length + ' 字）', 'ok');
                    }
                } catch (e) {}
            }, 1500);
            // 面板获得焦点时立即读回
            window.addEventListener('focus', function () {
                try {
                    var text = fs.readFileSync(editFile, 'utf8');
                    if (text !== lastContent) {
                        lastContent = text;
                        $('promptText').value = text;
                        log('✓ 已从记事本读回提示词（' + text.length + ' 字）', 'ok');
                    }
                } catch (e) {}
            });
        } catch (e) {
            log('✗ 记事本打开失败：' + (e.message || e), 'err');
        }
    };

    // 通用的记事本编辑函数（用于外地API接口的提示词）
    function setupNotepadEdit(btnId, textareaId, label) {
        $(btnId).onclick = async function () {
            try {
                var tempPath = await psCmd('temp');
                if (!tempPath) return;
                var editFile = tempPath + '/api_' + textareaId + '_edit.txt';
                var fs = require('fs');
                fs.writeFileSync(editFile, $(textareaId).value || '', 'utf8');
                var { exec } = require('child_process');
                exec('notepad.exe "' + editFile + '"');
                log('→ 已用记事本打开' + label + '，编辑保存后切回面板自动读回', 'info');
                var lastContent = $(textareaId).value;
                var pollTimer = setInterval(function () {
                    try {
                        var text = fs.readFileSync(editFile, 'utf8');
                        if (text !== lastContent) {
                            lastContent = text;
                            $(textareaId).value = text;
                            log('✓ 已从记事本读回' + label + '（' + text.length + ' 字）', 'ok');
                        }
                    } catch (e) {}
                }, 1500);
                window.addEventListener('focus', function () {
                    try {
                        var text = fs.readFileSync(editFile, 'utf8');
                        if (text !== lastContent) {
                            lastContent = text;
                            $(textareaId).value = text;
                            log('✓ 已从记事本读回' + label + '（' + text.length + ' 字）', 'ok');
                        }
                    } catch (e) {}
                });
            } catch (e) {
                log('✗ 记事本打开失败：' + (e.message || e), 'err');
            }
        };
    }
    setupNotepadEdit('btnEditApiPrompt', 'apiPrompt', '提示词');
    setupNotepadEdit('btnEditApiNegative', 'apiNegative', '反向提示词');
    setupNotepadEdit('btnEditLivepaintPrompt', 'livepaintPrompt', '提示词');

    // ---------- 实时绘画标签页 ----------
    // 实时联动按钮：自动捕获活动图层并生成
    var liveSyncTimer = null;
    var liveSyncToken = 0; // 每次启动/停止轮次号，防止已停止或切走的异步回调继续触发生成
    var liveSyncKeepUnlocked = false; // 停止联动后任务尚未收尾时，保持按钮可点击以便随时重新启动
    var lastB64Hash = ''; // 上次图像的哈希（用于检测是否有变化）
    function isLiveSyncActive(token) {
        return !!liveSyncTimer && token === liveSyncToken && activeTabName() === 'livepaint';
    }
    $('btnLivePaintSync').onclick = async function () {
        if (liveSyncTimer) {
            // 停止联动
            clearInterval(liveSyncTimer);
            liveSyncTimer = null;
            liveSyncToken++;
            lastB64Hash = '';
            this.textContent = '🔴 启动实时联动';
            if (taskBusy) {
                liveSyncKeepUnlocked = true;
                this.disabled = false;
                syncRunButtonState();
                var cancelBtn = $('btnCancel');
                if (cancelBtn && !cancelBtn.disabled && typeof cancelBtn.onclick === 'function') cancelBtn.onclick();
                log('→ 已停止实时联动并取消当前任务', 'info');
            } else {
                liveSyncKeepUnlocked = false;
                syncRunButtonState();
                log('→ 已停止实时联动', 'info');
            }
            return;
        }
        // 启动联动
        liveSyncKeepUnlocked = false;
        lastB64Hash = ''; // 每次重新启动都先生成首帧，避免沿用上次联动的图像哈希而跳过
        this.disabled = false;
        this.textContent = '⏹️ 停止实时联动';
        log('→ 启动实时联动（每2秒自动取图生成）…', 'info');

        var syncToken = ++liveSyncToken;
        liveSyncTimer = setInterval(async function () {
            try {
                // 检查轮次、当前标签页、是否正在生成，避免停止/切页后旧回调继续触发生成
                if (!isLiveSyncActive(syncToken)) return;
                if (taskBusy || state.promptId) return;
                // 捕获活动图层
                var tempPath = await psCmd('temp');
                if (!isLiveSyncActive(syncToken)) return;
                var stamp = Date.now();
                var inFile = tempPath + '/live_sync_' + stamp + '.jpg';
                await psCmd('capture', 'active_layer', inFile);
                if (!isLiveSyncActive(syncToken)) return;
                var b64 = window.PS.fsReadB64(inFile);
                if (!b64) return;
                // 检查图像是否有变化（比较哈希值）
                var currentHash = b64.length + '_' + b64.substring(0, 100) + '_' + b64.substring(b64.length - 100);
                if (currentHash === lastB64Hash) {
                    // 图像没有变化，跳过本次生成
                    return;
                }
                lastB64Hash = currentHash;
                // 上传到 ComfyUI
                var server = getServer();
                var upName = 'live_sync_' + stamp + '.jpg';
                var saved = await window.ComfyUI.uploadImage(server, b64, upName);
                if (!isLiveSyncActive(syncToken)) return;
                if (!saved) return;
                // 更新工作流图片节点
                if (state.ctx && state.ctx.api) {
                    var customNodeId = $('livePaintNodeId').value.trim();
                    var targetNodes = [];
                    if (customNodeId) {
                        // 使用自定义节点ID
                        targetNodes = [customNodeId];
                    } else {
                        // 自动检测
                        targetNodes = resolveOverrideNodes(state.ctx);
                    }
                    targetNodes.forEach(function (nid) {
                        if (state.ctx.api[nid]) {
                            if (isImageLoaderType(state.ctx.api[nid].class_type)) {
                                state.ctx.api[nid].inputs.image = saved;
                            }
                            if (state.ctx.api[nid].class_type === 'Painter') {
                                state.ctx.api[nid].inputs.mask = saved;
                            }
                        }
                    });
                    // 通用化修复：遍历所有节点，找到 Painter 节点并替换 mask 输入
                    for (var pid in state.ctx.api) {
                        if (state.ctx.api[pid] && state.ctx.api[pid].class_type === 'Painter') {
                            state.ctx.api[pid].inputs.mask = saved;
                        }
                    }
                }
                // 触发生成
                run('livepaint');
            } catch (e) {
                // 旧轮次回调出错时静默退出，不影响当前标签页/新轮次
                if (syncToken !== liveSyncToken) return;
                // 生成失败，强制停止实时联动
                log('✗ 生成失败，已停止实时联动: ' + (e.message || e), 'err');
                clearInterval(liveSyncTimer);
                liveSyncTimer = null;
                liveSyncToken++;
                lastB64Hash = '';
                $('btnLivePaintSync').textContent = '🔴 启动实时联动';
                $('btnLivePaintSync').classList.remove('btn-danger');
                syncRunButtonState();
            }
        }, 2000);
        syncRunButtonState();
    };

    // 清空自定义节点ID
    $('btnLivePaintNodeClear').onclick = function () {
        $('livePaintNodeId').value = '';
    };

    // 外补画板边距输入框（是否有光标待输入）
    var OUTPAINT_IDS = ['outpaintLeft', 'outpaintTop', 'outpaintRight', 'outpaintBottom'];
    function outpaintInputFocused() {
        var ae = document.activeElement;
        if (!ae) return false;
        for (var i = 0; i < OUTPAINT_IDS.length; i++) {
            if (ae === $(OUTPAINT_IDS[i])) return true;
        }
        return false;
    }
    // 手动输入外补边距后：按四边留白调整画布，并把活动图层移到对应位置
    function syncCanvasFromOutpaint() {
        var lEl = $('outpaintLeft'), tEl = $('outpaintTop'), rEl = $('outpaintRight'), bEl = $('outpaintBottom');
        if (!lEl || !tEl || !rEl || !bEl) return;
        var L = parseInt(lEl.value, 10) || 0;
        var T = parseInt(tEl.value, 10) || 0;
        var R = parseInt(rEl.value, 10) || 0;
        var B = parseInt(bEl.value, 10) || 0;
        if (L < 0 || T < 0 || R < 0 || B < 0) { log('⚠ 外补边距不能为负数', 'warn'); return; }
        psCmd('outpaint_canvas', L, T, R, B).then(function (res) {
            var m = /^(\d+)x(\d+)\|(\d+)x(\d+)x(\d+)x(\d+)$/.exec(String(res || ''));
            if (m) log('✓ PS 画布已按外补调整为 ' + m[1] + 'x' + m[2] + '（左 ' + L + '、上 ' + T + '）', 'ok');
            else log('✓ 画布已调整：' + res, 'ok');
        }).catch(function (e) {
            log('✗ 调整画布失败：' + (e && e.message ? e.message : e), 'err');
        });
    }
    OUTPAINT_IDS.forEach(function (id) {
        var el = $(id);
        if (!el) return;
        el.addEventListener('change', syncCanvasFromOutpaint);
    });

    // 重绘幅度：滑杆与数值框双向同步，改动即按工作流记忆
    (function () {
        var slider = $('denoiseSlider'), num = $('denoiseValue');
        if (!slider || !num) return;
        function persist(v) {
            try {
                if (state.denoiseWf) localStorage.setItem(denoiseStoreKey(state.denoiseWf), String(v));
            } catch (e) {}
        }
        slider.oninput = function () {
            var v = Math.round(parseFloat(this.value) * 100) / 100;
            num.value = v;
            persist(v);
        };
        num.oninput = function () {
            var v = parseFloat(this.value);
            if (!isFinite(v)) return;
            slider.value = Math.min(1, Math.max(0, v));
            persist(readDenoiseUI());
        };
        num.onchange = function () {
            setDenoiseUI(readDenoiseUI());
            persist(readDenoiseUI());
        };
    })();

    // 图像缩放「默认像素」按钮：锁定宽高，运行任务时忽略 ImageResize 节点
    $('btnImgResizeDefault').onclick = function () {
        toggleResizeDefault('workflow');
    };
    $('btnLiveImgResizeDefault').onclick = function () {
        toggleResizeDefault('livepaint');
    };
    $('btnImgResizeLock').onclick = function () {
        toggleRatioLock('workflow');
    };
    $('btnLiveImgResizeLock').onclick = function () {
        toggleRatioLock('livepaint');
    };
    $('btnBatchResizeLock').onclick = function () {
        toggleRatioLock('batch');
    };
    $('btnBatchResizeDefault').onclick = function () {
        toggleBatchResizeDefault();
    };
    (function bindGenBatchPersist() {
        var input = $('genBatchCount');
        if (!input) return;
        input.addEventListener('change', function () {
            var val = readGenBatchUI();
            setGenBatchUI(val);
            var wfName = state.localWfName || state.wfName || state.genBatchWf || '';
            try { localStorage.setItem(genBatchStoreKey(wfName), String(val)); } catch (e) {}
        });
    })();

    // 手动修改图像缩放宽高后，同步调整 PS 画布尺寸（以画布中点为原点）
    function syncCanvasFromInputs(wId, hId) {
        var wEl = $(wId), hEl = $(hId);
        if (!wEl || !hEl) return;
        var w = parseInt(wEl.value, 10);
        var h = parseInt(hEl.value, 10);
        if (!(w > 0) || !(h > 0)) return;
        if (w > 30000 || h > 30000) {
            log('⚠ 宽高超出 PS 上限（30000px），未调整画布', 'warn');
            return;
        }
        var tab = (String(wId).indexOf('live') === 0) ? 'livepaint' : 'workflow';
        psCmd('canvas_size', w, h).then(function (res) {
            var m = /^(\d+)x(\d+)$/.exec(String(res || ''));
            if (m) {
                setResizeSize(m[1], m[2], tab);
                log('✓ PS 画布已调整为 ' + m[1] + 'x' + m[2], 'ok');
            }
        }).catch(function (e) {
            log('✗ 调整画布失败：' + (e && e.message ? e.message : e), 'err');
        });
    }
    [['workflow', 'imgResizeWidth', 'imgResizeHeight'], ['livepaint', 'liveImgResizeWidth', 'liveImgResizeHeight']].forEach(function (pair) {
        var tab = pair[0], wId = pair[1], hId = pair[2];
        var wEl = $(wId), hEl = $(hId);
        if (wEl) {
            wEl.addEventListener('input', function () { applyRatioInput(tab, 'w'); });
            wEl.addEventListener('change', function () { syncCanvasFromInputs(wId, hId); });
        }
        if (hEl) {
            hEl.addEventListener('input', function () { applyRatioInput(tab, 'h'); });
            hEl.addEventListener('change', function () { syncCanvasFromInputs(wId, hId); });
        }
    });
    // 批量任务输出分辨率：仅做等比联动，不同步 PS 画布
    [['batch', 'batchOutWidth', 'batchOutHeight']].forEach(function (pair) {
        var tab = pair[0], wId = pair[1], hId = pair[2];
        var wEl = $(wId), hEl = $(hId);
        if (wEl) wEl.addEventListener('input', function () { applyRatioInput(tab, 'w'); });
        if (hEl) hEl.addEventListener('input', function () { applyRatioInput(tab, 'h'); });
    });

    // 取图按钮：把实时绘画窗口中的图像取到 PS 当前文档新建图层
    $('btnLivePaintCapture').onclick = async function () {
        try {
            var imgEl = document.querySelector('#livepaintCanvas img');
            if (!imgEl || !imgEl.src) {
                log('✗ 没有可获取的图像', 'err');
                return;
            }
            log('→ 正在取图到 Photoshop…', 'info');
            // 从 img src 中提取 base64 或 URL
            var src = imgEl.src;
            var tempPath = await psCmd('temp');
            var outFile = tempPath + '/livepaint_capture.jpg';
            var fs = require('fs');
            if (src.indexOf('data:image') === 0) {
                // base64 直接写文件
                var b64 = src.split(',')[1];
                fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
            } else {
                // URL 下载
                var http = require('http');
                var https = require('https');
                var mod = src.indexOf('https:') === 0 ? https : http;
                mod.get(src, function (res) {
                    var chunks = [];
                    res.on('data', function (c) { chunks.push(c); });
                    res.on('end', function () {
                        fs.writeFileSync(outFile, Buffer.concat(chunks));
                        psCmd('import', outFile, 'new_layer', 'livepaint');
                        log('✓ 已取图到当前文档新建图层', 'ok');
                    });
                });
                return;
            }
            await psCmd('import', outFile, 'new_layer', 'livepaint');
            log('✓ 已取图到当前文档新建图层', 'ok');
        } catch (e) {
            log('✗ 取图失败: ' + (e.message || e), 'err');
        }
    };

    // 计算本次要替换的图片节点
    function resolveOverrideNodes(ctx) {
        var mode = $('overrideSel').value;
        if (mode === 'all') return ctx.loadNodes.slice();
        if (mode === 'auto') {
            var primary = window.Graph2API.primarySave(ctx);
            var srcs = window.Graph2API.imageSourcesOf(ctx, primary);
            if (srcs.length) return srcs;
            // 无主输出可回溯时（如只用预览输出的工作流）：回退到第一个 LoadImage
            if (ctx.loadNodes.length) return [ctx.loadNodes[0]];
            return [];
        }
        return [mode]; // 指定节点
    }

    // ---------- PS 调用封装 ----------
    function psCmd(cmd, a, b, c, d, e, f, g) {
        return new Promise(function (resolve, reject) {
            var parts = ['psDispatch(' + JSON.stringify(cmd)];
            [a, b, c, d, e, f, g].forEach(function (v) {
                if (v !== undefined) parts.push(JSON.stringify(v));
            });
            parts.push(')');
            window.PS.evalScript(parts.join(', '), function (res) {
                if (res === '__error__no_cep__') { reject('无法调用 Photoshop（CEP 环境异常）'); return; }
                var txt = String(res);
                if (txt.indexOf('ERROR::') === 0) { reject(txt.slice(7)); return; }
                if (txt.indexOf('OK::') === 0) { resolve(txt.slice(4)); return; }
                resolve(txt);
            });
        });
    }

    // ---------- 检测连接 ----------
    // 自动检测 ComfyUI 目录（多种方式）
    // ---------- 识别 ComfyUI 安装形态：独立部署（整合包） / 桌面版（Electron） ----------
    // 独立部署：<root>\python\pythonw.exe + <root>\ComfyUI\main.py，用 pythonw 启动
    // 桌面版：<root>\ComfyUI.exe（后端在 resources\ComfyUI 里），直接启动 exe
    function comfyInstall(root) {
        var res = { mode: null, root: '', exe: '', workDir: '' };
        try {
            var fs = require('fs');
            var r = String(root || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');
            res.root = r;
            if (!r) return res;
            if (fs.existsSync(r + '\\python\\pythonw.exe') && fs.existsSync(r + '\\ComfyUI')) {
                res.mode = 'portable';
                res.exe = r + '\\python\\pythonw.exe';
                res.workDir = r + '\\ComfyUI';
                return res;
            }
            // 用户可能直接填了内层 <root>\ComfyUI 目录
            var parent = r.replace(/\\[^\\]+$/, '');
            if (parent !== r && fs.existsSync(r + '\\main.py') && fs.existsSync(parent + '\\python\\pythonw.exe')) {
                res.mode = 'portable';
                res.root = parent;
                res.exe = parent + '\\python\\pythonw.exe';
                res.workDir = r;
                return res;
            }
            // 桌面版：exe 名可能是 ComfyUI.exe / comfyui.exe，兜底扫一层目录
            var names = ['\\ComfyUI.exe', '\\comfyui.exe', '\\ComfyUI Desktop.exe'];
            for (var i = 0; i < names.length; i++) {
                if (fs.existsSync(r + names[i])) { res.mode = 'desktop'; res.exe = r + names[i]; return res; }
            }
            try {
                var items = fs.readdirSync(r);
                for (var j = 0; j < items.length; j++) {
                    if (/^comfy.*\.exe$/i.test(items[j])) { res.mode = 'desktop'; res.exe = r + '\\' + items[j]; return res; }
                }
            } catch (e) {}
            if (fs.existsSync(r + '\\resources\\ComfyUI\\main.py')) { res.mode = 'desktop'; return res; }
            // 用户直接填了 <install>\resources\ComfyUI 后端目录：往上找 exe
            var gp = parent.replace(/\\[^\\]+$/, '');
            if (gp !== parent && gp !== r && fs.existsSync(gp + '\\ComfyUI.exe')) {
                res.mode = 'desktop';
                res.root = gp;
                res.exe = gp + '\\ComfyUI.exe';
                return res;
            }
        } catch (e) {}
        return res;
    }

    // 桌面版把模型/输入输出/用户数据放在「基础目录」，默认在 %APPDATA%\ComfyUI（也可能被用户改到别处）
    function desktopBasePaths() {
        var out = [];
        try {
            var env = (typeof process !== 'undefined' && process.env) ? process.env : {};
            if (env.APPDATA) out.push(String(env.APPDATA).replace(/\\/g, '/').replace(/[\/]+$/, '') + '/ComfyUI');
            if (env.LOCALAPPDATA) out.push(String(env.LOCALAPPDATA).replace(/\\/g, '/').replace(/[\/]+$/, '') + '/ComfyUI');
            // 桌面版安装时允许改「基础目录」，常见选择是「文档\ComfyUI」
            if (env.USERPROFILE) out.push(String(env.USERPROFILE).replace(/\\/g, '/').replace(/[\/]+$/, '') + '/Documents/ComfyUI');
        } catch (e) {}
        return out;
    }

    // 列出所有可能存在的 ComfyUI 日志文件（独立部署 + 桌面版，含带日期后缀的日志）
    function comfyLogFiles() {
        var out = [];
        try {
            var fs = require('fs');
            var r = ($('comfyDir').value || '').trim().replace(/\\/g, '/').replace(/[\/]+$/, '');
            // 用户可能填的是内层目录，统一换算成安装根目录再找日志
            try {
                var it = comfyInstall(r);
                if (it.mode === 'portable' && it.root) r = it.root.replace(/\\/g, '/');
            } catch (e) {}
            var fixed = [];
            var dirs = [];
            if (r) {
                fixed.push(r + '/ComfyUI/user/comfyui.log', r + '/user/comfyui.log', r + '/ComfyUI/comfyui.log');
                fixed.push(r + '/logs/comfyui.log', r + '/resources/ComfyUI/user/comfyui.log');
                dirs.push(r + '/logs', r + '/ComfyUI/logs', r + '/resources/ComfyUI/logs');
            }
            desktopBasePaths().forEach(function (b) {
                fixed.push(b + '/logs/comfyui.log', b + '/user/comfyui.log');
                dirs.push(b + '/logs');
            });
            // 日志目录里最新的 comfy*.log（桌面版常带日期后缀）
            dirs.forEach(function (d) {
                try {
                    var ns = fs.readdirSync(d), best = '', bestT = 0;
                    ns.forEach(function (n) {
                        if (!/^comfy.*\.(log|txt)$/i.test(n)) return;
                        try {
                            var st = fs.statSync(d + '/' + n);
                            if (st.mtimeMs > bestT) { bestT = st.mtimeMs; best = d + '/' + n; }
                        } catch (e) {}
                    });
                    if (best) fixed.push(best);
                } catch (e) {}
            });
            fixed.forEach(function (p) {
                try { if (fs.existsSync(p)) out.push(p); } catch (e) {}
            });
        } catch (e) {}
        return out;
    }

    // 判断某个目录是否（或某一层子目录是）ComfyUI 安装根，返回可用的根目录
    function comfyRootAt(dir) {
        try {
            var fs = require('fs');
            var d = String(dir || '').replace(/\//g, '\\').replace(/\\+$/, '');
            if (!d) return '';
            // 整合包判定：python\pythonw.exe（本机）或官方便携包 python_embeded\python.exe
            var hasPy = function (p) {
                return fs.existsSync(p + '\\python\\pythonw.exe') || fs.existsSync(p + '\\python\\python.exe') ||
                       fs.existsSync(p + '\\python_embeded\\python.exe') || fs.existsSync(p + '\\python_embeded\\pythonw.exe');
            };
            // 独立部署（标准整合包）
            if (hasPy(d) && fs.existsSync(d + '\\ComfyUI')) return d;
            // 独立部署（传进来的其实是内层 ComfyUI 目录）
            if (fs.existsSync(d + '\\main.py')) {
                var up = d.replace(/\\[^\\]+$/, '');
                if (up !== d && hasPy(up)) return up;
            }
            // 桌面版（Electron）
            if (fs.existsSync(d + '\\ComfyUI.exe')) return d;
            if (fs.existsSync(d + '\\resources\\ComfyUI\\main.py')) return d;
            // 解压出双层目录的整合包（<包>\<包>\python\pythonw.exe）：只看一层子目录
            try {
                var subs = fs.readdirSync(d);
                for (var i = 0; i < subs.length && i < 40; i++) {
                    var p = d + '\\' + subs[i];
                    try {
                        if (!fs.statSync(p).isDirectory()) continue;
                        if (hasPy(p) && fs.existsSync(p + '\\ComfyUI')) return p;
                        if (fs.existsSync(p + '\\ComfyUI\\python\\pythonw.exe') || fs.existsSync(p + '\\ComfyUI\\python\\python.exe') || fs.existsSync(p + '\\ComfyUI\\python_embeded\\python.exe')) return p;
                        if (fs.existsSync(p + '\\ComfyUI.exe')) return p;
                    } catch (e2) {}
                }
            } catch (e3) {}
        } catch (e) {}
        return '';
    }

    // 解析 Get-Process 输出的路径列表，反推安装目录
    function comfyDirFromProcPaths(text) {
        var paths = [];
        try {
            var j = JSON.parse(String(text || 'null'));
            if (typeof j === 'string') paths = [j];
            else if (j && j.length !== undefined) paths = j;
            else if (j) paths = [j];
        } catch (e) { return ''; }
        for (var i = 0; i < paths.length; i++) {
            var p = String(paths[i] || '').replace(/\//g, '\\');
            if (!p) continue;
            if (/\\ComfyUI\.exe$/i.test(p)) {
                var hitD = comfyRootAt(p.replace(/\\[^\\]+$/, ''));
                if (hitD) return hitD;
            }
            if (/\\pythonw?\.exe$/i.test(p)) {
                // <root>\python\python.exe -> 往上两级就是安装根
                var dir2 = p.replace(/\\[^\\]+$/, '').replace(/\\[^\\]+$/, '');
                var hitP = comfyRootAt(dir2);
                if (hitP) return hitP;
            }
        }
        return '';
    }

    // 异步从正在运行的进程反推安装目录（不阻塞面板）
    function detectComfyDirFromProcessAsync(done) {
        var finished = false;
        var finish = function (dir) {
            if (finished) return;
            finished = true;
            done(dir || '');
        };
        try {
            var cp = require('child_process');
            var ps = "Get-Process -Name pythonw,python,ComfyUI -ErrorAction SilentlyContinue | ForEach-Object { $_.Path } | ConvertTo-Json -Compress";
            cp.execFile('powershell.exe',
                ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', ps],
                { encoding: 'utf8', timeout: 8000, windowsHide: true },
                function (err, stdout) {
                    if (err && !stdout) { finish(''); return; }
                    var dir = comfyDirFromProcPaths(stdout);
                    finish(dir ? dir.replace(/\\/g, '/') + '/' : '');
                });
        } catch (e) {
            finish('');
        }
    }

    function detectComfyDir() {
        var fs = require('fs');

        // 方式1：从已配置的工作流目录反推（最可靠）
        // wfDir 格式通常是：xxx/ComfyUI/user/default/workflows
        // 反推：去掉 user/default/workflows 三级，就是 ComfyUI 目录
        var wfDir = $('wfDir') ? $('wfDir').value.trim() : '';
        if (wfDir) {
            var normalized = wfDir.replace(/\\/g, '/');
            // 匹配 .../ComfyUI/user/default/workflows
            var m = normalized.match(/^(.+\/ComfyUI)\/user\/default\/workflows$/i);
            if (m) {
                var inferred = m[1] + '/';
                if (fs.existsSync(inferred + 'python/pythonw.exe')) {
                    return inferred;
                }
            }
        }

        // 方式2：扫描所有盘符根目录下的 ComfyUI
        var drives = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
        var scanStart = Date.now();
        for (var di = 0; di < drives.length; di++) {
            var drive = drives[di] + ':/';
            if (!fs.existsSync(drive)) continue;
            // 扫描根目录下一层
            try {
                var items = fs.readdirSync(drive);
                for (var ii = 0; ii < items.length; ii++) {
                    var item = items[ii];
                    if (/comfy/i.test(item)) {
                        var hit1 = comfyRootAt(drive + item);
                        if (hit1) return hit1.replace(/\\/g, '/') + '/';
                    }
                }
                // 顶层文件夹名不含 comfy（如 D:\AI\software\ComfyUI）：只对少数常见目录下探一层
                var secondPass = /^(ai|ai工具|ai-tools|tools|apps|app|software|soft|sd|stable|python|work|workspace|project|projects|软件|程序|工具)$/i;
                for (var i2 = 0; i2 < items.length; i2++) {
                    if (Date.now() - scanStart > 3000) break;
                    if (!secondPass.test(items[i2])) continue;
                    var lvl2;
                    try { lvl2 = fs.readdirSync(drive + items[i2]); } catch (e) { continue; }
                    for (var i3 = 0; i3 < lvl2.length && i3 < 200; i3++) {
                        if (!/comfy/i.test(lvl2[i3])) continue;
                        var hit2 = comfyRootAt(drive + items[i2] + '/' + lvl2[i3]);
                        if (hit2) return hit2.replace(/\\/g, '/') + '/';
                    }
                }
            } catch (e) {}
        }

        // 方式3：常见路径兜底
        var candidates = [
            'I:/AI/ComfyUI/',
            'C:/ComfyUI/',
            'D:/ComfyUI/',
            'C:/AI/ComfyUI/',
            'D:/AI/ComfyUI/'
        ];
        for (var ci = 0; ci < candidates.length; ci++) {
            var d = candidates[ci];
            if (fs.existsSync(d + 'python/pythonw.exe') && fs.existsSync(d + 'ComfyUI/main.py')) {
                return d;
            }
        }
        // 方式4：桌面版（Electron）常见安装位置
        var desktopCands = [];
        try {
            var env = (typeof process !== 'undefined' && process.env) ? process.env : {};
            if (env.LOCALAPPDATA) {
                desktopCands.push(String(env.LOCALAPPDATA).replace(/\\/g, '/') + '/Programs/@comfyorgcomfyui-electron/');
                desktopCands.push(String(env.LOCALAPPDATA).replace(/\\/g, '/') + '/Programs/ComfyUI/');
            }
            if (env.ProgramFiles) desktopCands.push(String(env.ProgramFiles).replace(/\\/g, '/') + '/ComfyUI/');
        } catch (e) {}
        for (var di2 = 0; di2 < desktopCands.length; di2++) {
            var dd = desktopCands[di2];
            if (fs.existsSync(dd + 'ComfyUI.exe') || fs.existsSync(dd + 'resources/ComfyUI/main.py')) {
                return dd;
            }
        }
        return '';
    }

    // 从 localStorage 读取或自动检测 ComfyUI 目录
    var savedComfyDir = localStorage.getItem('comfyui-dir') || '';
    if (savedComfyDir) {
        $('comfyDir').value = savedComfyDir;
    } else {
        var detected = detectComfyDir();
        if (detected) {
            $('comfyDir').value = detected;
            localStorage.setItem('comfyui-dir', detected);
        } else {
            // 目录扫描没结果：异步从“正在运行的 ComfyUI 进程”反推，避免初次打开面板被 PowerShell 拖慢
            detectComfyDirFromProcessAsync(function (dir) {
                if (dir && !$('comfyDir').value.trim()) {
                    $('comfyDir').value = dir;
                    localStorage.setItem('comfyui-dir', dir);
                    log('✓ 已从运行中的 ComfyUI 反推出目录：' + dir, 'ok');
                    if (typeof refreshComfyIO === 'function') refreshComfyIO();
                }
            });
        }
    }

    // 目录输入框变化时保存，并在日志里给出“这个目录对不对”的即时反馈
    $('comfyDir').onchange = function () {
        var v = $('comfyDir').value.trim();
        localStorage.setItem('comfyui-dir', v);
        if (v) {
            var root = '';
            try {
                root = comfyRootAt(v);
                if (!root) {
                    var it = comfyInstall(v);
                    if (it.mode) root = it.root || v;
                }
            } catch (e) {}
            if (root) {
                log('✓ 检测到 ComfyUI', 'ok');
                if (root.replace(/[\/\\]+$/, '') !== v.replace(/[\/\\]+$/, '')) {
                    log('→ 实际根目录：' + root, 'info');
                }
            } else {
                log('✗ 该目录没有发现 ComfyUI', 'err');
            }
            diag('dir change "' + v + '" root="' + root + '"');
            // 无论目录校验结果如何，都立刻按真实连接情况刷新状态（状态只代表“连没连上”，不代表目录对错）
            try { checkComfyStatus(); } catch (e) { diag('checkComfyStatus throw ' + e); }
        }
        if (typeof refreshComfyIO === 'function') refreshComfyIO();
    };

    // 刷新按钮：自动检测 ComfyUI 目录
    $('btnRefreshComfyDir').onclick = function () {
        log('→ 正在自动检测 ComfyUI 目录…', 'info');
        var apply = function (detected) {
            if (detected) {
                $('comfyDir').value = detected;
                localStorage.setItem('comfyui-dir', detected);
                log('✓ 已检测到 ComfyUI 目录：' + detected, 'ok');
                if (typeof refreshComfyIO === 'function') refreshComfyIO();
            } else {
                log('✗ 未检测到 ComfyUI 目录，请手动输入安装根目录（含 python\\pythonw.exe 或 ComfyUI.exe 的那层）', 'err');
            }
        };
        var quick = detectComfyDir();
        if (quick) { apply(quick); return; }
        // 扫描没命中：再看有没有正在运行的 ComfyUI，从进程路径反推（异步，不卡界面）
        detectComfyDirFromProcessAsync(apply);
    };

    // ---------- ComfyUI input/output 占用统计与清理 ----------
    function fmtBytes(n) {
        n = n || 0;
        if (n <= 0) return '0 B';
        if (n < 1024) return n + ' B';
        var kb = n / 1024;
        if (kb < 1024) return kb.toFixed(1) + ' KB';
        var mb = kb / 1024;
        if (mb < 1024) return mb.toFixed(1) + ' MB';
        return (mb / 1024).toFixed(2) + ' GB';
    }
    // 定位 ComfyUI 根目录（input/output 所在层）：优先「目录/ComfyUI」，其次目录本身，最后由工作流目录反推
    function comfyRootForIO() {
        try {
            var fs = require('fs');
            var cands = [];
            var cd = ($('comfyDir').value || '').trim().replace(/[\\/]+$/, '').replace(/\\/g, '/');
            if (cd) { cands.push(cd + '/ComfyUI'); cands.push(cd); cands.push(cd + '/resources/ComfyUI'); }
            // 桌面版：input/output 在基础目录（默认 %APPDATA%\ComfyUI）
            desktopBasePaths().forEach(function (b) { cands.push(b); cands.push(b + '/ComfyUI'); });
            var wf = String(state.wfDir || '').replace(/\\/g, '/').replace(/[\\/]+$/, '');
            var m = /^(.*)\/user\/default\/workflows$/i.exec(wf);
            if (m) cands.push(m[1]);
            for (var i = 0; i < cands.length; i++) {
                if (!cands[i]) continue;
                if (fs.existsSync(cands[i] + '/input') || fs.existsSync(cands[i] + '/output')) return cands[i];
            }
        } catch (e) {}
        return null;
    }
    var ioStatBusy = false;
    function refreshComfyIO() {
        var el = $('comfyIOInfo');
        if (!el || ioStatBusy) return;
        ioStatBusy = true;
        var openIn = $('btnOpenComfyInput');
        var openOut = $('btnOpenComfyOutput');
        try {
            var root = comfyRootForIO();
            var inEl = $('comfyInInfo');
            var outEl = $('comfyOutInfo');
            if (!root) {
                if (inEl) inEl.textContent = '未找到目录';
                if (outEl) outEl.textContent = '未找到目录';
                if (openIn) openIn.disabled = true;
                if (openOut) openOut.disabled = true;
                return;
            }
            var inS = window.PS.fsDirStats(root + '/input') || {};
            var outS = window.PS.fsDirStats(root + '/output') || {};
            var dim = currentThemeColors.textDim;
            if (inEl) { inEl.style.color = dim; inEl.textContent = (inS.files || 0) + ' 个文件 / ' + fmtBytes(inS.bytes); }
            if (outEl) { outEl.style.color = dim; outEl.textContent = (outS.files || 0) + ' 个文件 / ' + fmtBytes(outS.bytes); }
            if (openIn) { openIn.disabled = false; openIn.title = '打开目录：' + root + '/input'; }
            if (openOut) { openOut.disabled = false; openOut.title = '打开目录：' + root + '/output'; }
        } finally {
            ioStatBusy = false;
        }
    }
    // 用系统文件管理器打开本地目录
    function openLocalDir(dir) {
        try {
            var fs = require('fs');
            var path = require('path');
            if (!dir) return false;
            var target = path.normalize(dir);
            if (!fs.existsSync(target)) { try { fs.mkdirSync(target, { recursive: true }); } catch (eMk) {} }
            if (!fs.existsSync(target)) { log('✗ 目录不存在：' + target, 'err'); return false; }
            var cp = require('child_process');
            if (process.platform === 'win32') cp.execFile('explorer.exe', [target], function () {});
            else if (process.platform === 'darwin') cp.execFile('open', [target], function () {});
            else cp.execFile('xdg-open', [target], function () {});
            return true;
        } catch (e) {
            log('✗ 打开目录失败：' + (e.message || e), 'err');
            return false;
        }
    }
    $('btnOpenComfyInput').onclick = function () {
        var root = comfyRootForIO();
        if (!root) { log('✗ 未找到 ComfyUI 的 input 目录', 'err'); return; }
        openLocalDir(root + '/input');
    };
    $('btnOpenComfyOutput').onclick = function () {
        var root = comfyRootForIO();
        if (!root) { log('✗ 未找到 ComfyUI 的 output 目录', 'err'); return; }
        openLocalDir(root + '/output');
    };
    setInterval(refreshComfyIO, 10000);
    $('btnCleanComfyIO').onclick = function () {
        if (state.promptId) { log('⚠ 任务运行中，暂不能清理 input/output', 'warn'); return; }
        var root = comfyRootForIO();
        if (!root) { log('✗ 未找到 ComfyUI 的 input/output 目录', 'err'); return; }
        log('→ 开始永久清理 ' + root + ' 下的 input 与 output …', 'info');
        var a = window.PS.fsClearDir(root + '/input') || {};
        var b = window.PS.fsClearDir(root + '/output') || {};
        var removed = (a.removed || 0) + (b.removed || 0);
        var failed = (a.failed || 0) + (b.failed || 0);
        var bytes = (a.bytes || 0) + (b.bytes || 0);
        if (removed === 0 && failed === 0) {
            log('→ input 与 output 已经是空的，无需清理', 'info');
        } else {
            log('✓ 清理完成 —— input：删除 ' + (a.removed || 0) + ' 个 / ' + fmtBytes(a.bytes) +
                '；output：删除 ' + (b.removed || 0) + ' 个 / ' + fmtBytes(b.bytes), failed > 0 ? 'warn' : 'ok');
            if (failed > 0) log('⚠ 有 ' + failed + ' 个文件删除失败（可能正被 ComfyUI 占用）', 'warn');
        }
        refreshComfyIO();
    };
    refreshComfyIO();

    // ---------- ComfyUI 服务地址：以目录为准，自动检索并连接（UI 已不提供手填项） ----------
    var DEFAULT_SERVER = 'http://127.0.0.1:8188';
    var lastGoodServer = '';
    try { lastGoodServer = localStorage.getItem('comfyui-last-server') || ''; } catch (e) {}
    function getServer() {
        var v = '';
        try { v = $('server') ? String($('server').value || '').trim() : ''; } catch (e) {}
        return v || lastGoodServer || DEFAULT_SERVER;
    }
    function setServer(base) {
        base = String(base || '').replace(/[\/]+$/, '');
        if (!base) return;
        try { if ($('server')) $('server').value = base; } catch (e) {}
        lastGoodServer = base;
        try { localStorage.setItem('comfyui-last-server', base); } catch (e) {}
    }
    // 读 ComfyUI 日志尾部，抓它实际监听的地址（最可靠：日志里会打印 "To see the GUI go to: http://127.0.0.1:xxxx"）
    function comfyLogUrls() {
        var out = [];
        try {
            if (typeof require === 'undefined') return out;
            var fs = require('fs');
            var logs = comfyLogFiles();
            if (!logs.length) return out;
            logs.forEach(function (p) {
                try {
                    if (!fs.existsSync(p)) return;
                    var st = fs.statSync(p);
                    if (!st.size) return;
                    var start = Math.max(0, st.size - 131072);
                    var fd = fs.openSync(p, 'r');
                    var buf = Buffer.alloc(st.size - start);
                    if (buf.length) fs.readSync(fd, buf, 0, buf.length, start);
                    fs.closeSync(fd);
                    var txt = buf.toString('utf8');
                    // 只认 ComfyUI 自己打印的监听地址，避免误抓 Manager 更新用的外网 URL
                    var gui = null, m;
                    var reGui = /To see the GUI go to:\s*(https?:\/\/[^\s"']+)/gi;
                    while ((m = reGui.exec(txt))) gui = m[1];
                    if (!gui) {
                        var reLocal = /https?:\/\/(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\]):\d+/gi;
                        while ((m = reLocal.exec(txt))) gui = m[0];
                    }
                    if (gui) out.push(gui.replace(/[\/]+$/, ''));
                } catch (e) {}
            });
        } catch (e) {}
        return out;
    }
    // 依次探测：上次成功的地址 → 日志里的地址 → 常见端口，返回第一个真正在线的 base
    function autoDetectServer() {
        var cands = [];
        if (lastGoodServer) cands.push(lastGoodServer);
        comfyLogUrls().forEach(function (u) { cands.push(u); });
        ['8188', '8189', '8190', '8180', '8288', '8000', '8080', '8888'].forEach(function (p) {
            cands.push('http://127.0.0.1:' + p);
        });
        var uniq = [];
        cands.forEach(function (u) {
            u = String(u || '').replace(/[\/]+$/, '');
            if (u && uniq.indexOf(u) < 0) uniq.push(u);
        });
        var i = 0;
        // 单个候选最多等 2.5 秒，避免某个端口半开不开把检测卡死
        function probe(u) {
            return new Promise(function (resolve, reject) {
                var done = false;
                var t = setTimeout(function () {
                    if (done) return;
                    done = true;
                    reject(new Error('timeout'));
                }, 2500);
                window.ComfyUI.resolve(u).then(function (base) {
                    if (done) return;
                    done = true;
                    clearTimeout(t);
                    resolve(base);
                }, function (e) {
                    if (done) return;
                    done = true;
                    clearTimeout(t);
                    reject(e);
                });
            });
        }
        function next() {
            if (i >= uniq.length) return Promise.reject(new Error('未找到在线的 ComfyUI'));
            var u = uniq[i++];
            return probe(u).then(function (base) {
                setServer(base);
                return base;
            }).catch(next);
        }
        return Promise.resolve().then(next);
    }

    var comfyStarting = false;
    var comfyStopping = false;
    var comfyRetrying = false;
    var comfyHung = false;
    var hungProbeSeq = 0;

    function localPortForBase(base) {
        var m = /^(?:https?:\/\/)?(127\.0\.0\.1|localhost|\[::1\])(?::(\d+))?/i.exec(String(base || '').trim());
        if (!m) return 0;
        var p = parseInt(m[2] || '8188', 10);
        return (p > 0 && p < 65536) ? p : 0;
    }

    function probeLocalPort(port) {
        return new Promise(function (resolve) {
            var net;
            try { net = require('net'); } catch (e) { resolve(false); return; }
            var done = false;
            var sock = null;
            function finish(v) {
                if (done) return;
                done = true;
                try { if (sock) sock.destroy(); } catch (e) {}
                resolve(v);
            }
            try {
                sock = net.connect({ host: '127.0.0.1', port: port });
                sock.setTimeout(800, function () { finish(false); });
                sock.once('connect', function () { finish(true); });
                sock.once('error', function () { finish(false); });
            } catch (e) { finish(false); }
        });
    }

    var comfyProcCache = { at: 0, alive: false };
    function resetComfyProcCache() {
        comfyProcCache.at = 0;
        comfyProcCache.alive = false;
    }

    // 服务无响应时再检查配置目录下是否残留 python/pythonw/ComfyUI 进程（卡死或重复启动）
    function probeComfyProcessAlive() {
        var now = Date.now();
        if (comfyProcCache.at && (now - comfyProcCache.at) < 8000) {
            return Promise.resolve(comfyProcCache.alive);
        }
        return new Promise(function (resolve) {
            try {
                var comfyDir = $('comfyDir').value.trim() || '';
                var root = comfyDir.replace(/\//g, '\\').replace(/\\+$/, '');
                var inst = comfyInstall(root);
                if (inst.root) root = inst.root;
                root = String(root).replace(/'/g, "''");
                var psCmd = "$r='" + root + "'; " +
                    "$k=@(Get-Process -ErrorAction SilentlyContinue | Where-Object { " +
                    "($_.ProcessName -eq 'pythonw' -or $_.ProcessName -eq 'python' -or $_.ProcessName -eq 'ComfyUI' -or $_.ProcessName -eq 'comfyui') -and $_.Path -and " +
                    "($_.Path -like ($r + '\\*')) }); " +
                    "if($k.Count -gt 0){ Write-Output ('ALIVE=' + $k.Count) } else { Write-Output 'ALIVE=0' }";
                var { execFile } = require('child_process');
                execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', psCmd],
                    { windowsHide: true, timeout: 5000 },
                    function (err, stdout) {
                        var m = /ALIVE=(\d+)/.exec(String(stdout || ''));
                        var alive = !!(m && parseInt(m[1], 10) > 0);
                        comfyProcCache.at = Date.now();
                        comfyProcCache.alive = alive;
                        resolve(alive);
                    });
            } catch (e) { resolve(false); }
        });
    }

    // 端口还在监听但 HTTP 不响应，或服务离线但仍有 ComfyUI 进程残留 → 判定为进程卡死；只探测本机
    function probeAnyLocalComfyPort() {
        var ports = [];
        function add(base) {
            var p = localPortForBase(base);
            if (p && ports.indexOf(p) < 0) ports.push(p);
        }
        add(getServer());
        try { comfyLogUrls().forEach(add); } catch (e) {}
        add(DEFAULT_SERVER);
        if (!ports.length) return Promise.resolve(false);
        return new Promise(function (resolve) {
            var i = 0, done = false;
            function next() {
                if (done) return;
                if (i >= ports.length) { done = true; resolve(false); return; }
                probeLocalPort(ports[i++]).then(function (ok) {
                    if (done) return;
                    if (ok) { done = true; resolve(true); }
                    else next();
                });
            }
            next();
        });
    }

    function setComfyHung(hung) {
        hung = !!hung;
        comfyHung = hung;
        try {
            var el = $('comfyStatus');
            if (el && el.getAttribute('data-online') !== '1') {
                if (hung) {
                    el.textContent = '本地ComfyUI无响应（可点击重试）';
                    el.style.color = '#e74c3c';
                    el.setAttribute('data-online', '0');
                } else if (String(el.textContent || '').indexOf('无响应') >= 0) {
                    el.textContent = '本地ComfyUI未连接';
                    el.style.color = '#e74c3c';
                    el.setAttribute('data-online', '0');
                }
            }
        } catch (e) {}
        refreshComfyButtons();
    }

    function refreshComfyHungByPort() {
        if (comfyStarting || comfyStopping || comfyRetrying) return;
        var seq = ++hungProbeSeq;
        probeAnyLocalComfyPort().then(function (listening) {
            if (listening) return true;
            return probeComfyProcessAlive();
        }).then(function (abnormal) {
            if (seq !== hungProbeSeq) return;
            if (comfyStarting || comfyStopping || comfyRetrying) return;
            var online = false;
            try { online = $('comfyStatus') && $('comfyStatus').getAttribute('data-online') === '1'; } catch (e) {}
            if (online) return;
            setComfyHung(!!abnormal);
        });
    }

    // 结束指定安装目录下的 ComfyUI 进程；返回实际结束的进程数
    function killComfyProcesses(callback) {
        try {
            var comfyDir = $('comfyDir').value.trim() || '';
            var root = comfyDir.replace(/\//g, '\\').replace(/\\+$/, '');
            var inst = comfyInstall(root);
            if (inst.root) root = inst.root;
            root = String(root).replace(/'/g, "''");
            var psCmd = '';
            if (inst.mode === 'desktop') {
                psCmd = "$r='" + root + "'; " +
                    "$k=@(Get-Process -ErrorAction SilentlyContinue | Where-Object { " +
                    "$_.ProcessName -eq 'ComfyUI' -or " +
                    "(($_.ProcessName -eq 'python' -or $_.ProcessName -eq 'pythonw') -and $_.Path -and ($_.Path -like ($r + '\\*')) ) }); " +
                    "if($k.Count -eq 0){ $k=@(Get-CimInstance Win32_Process -Filter \"Name='ComfyUI.exe'\" -ErrorAction SilentlyContinue) }; " +
                    "$k | ForEach-Object { if($_ -is [System.Diagnostics.Process]){ Stop-Process -Id $_.Id -Force } else { Stop-Process -Id $_.ProcessId -Force } }; " +
                    "Write-Output ('KILLED=' + @($k).Count)";
            } else {
                psCmd = "$r='" + root + "'; " +
                    "$k=@(Get-Process -ErrorAction SilentlyContinue | Where-Object { " +
                    "($_.ProcessName -eq 'pythonw' -or $_.ProcessName -eq 'python') -and $_.Path -and " +
                    "($_.Path -like ($r + '\\python\\*') -or $_.Path -like ($r + '\\*')) }); " +
                    "if($k.Count -eq 0){ " +
                    "$k=@(Get-CimInstance Win32_Process -Filter \"Name='python.exe' OR Name='pythonw.exe'\" -ErrorAction SilentlyContinue | " +
                    "Where-Object { $_.CommandLine -and ($_.CommandLine -match 'main\\.py') -and ($_.CommandLine -match 'ComfyUI') }) }; " +
                    "$k | ForEach-Object { if($_ -is [System.Diagnostics.Process]){ Stop-Process -Id $_.Id -Force } else { Stop-Process -Id $_.ProcessId -Force } }; " +
                    "Write-Output ('KILLED=' + @($k).Count)";
            }
            var { execFile } = require('child_process');
            execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', psCmd],
                { windowsHide: true, timeout: 15000 },
                function (err, stdout) {
                    var m = /KILLED=(\d+)/.exec(String(stdout || ''));
                    var n = m ? parseInt(m[1], 10) : 0;
                    if (callback) callback(n, err);
                });
        } catch (e) {
            if (callback) callback(0, e);
        }
    }

    // 清理卡死进程后自动启动
    function retryComfyUI() {
        if (comfyStarting || comfyStopping || comfyRetrying) return;
        comfyRetrying = true;
        comfyHung = false;
        hungProbeSeq++;
        resetComfyProcCache();
        refreshComfyButtons();
        log('→ 检测到 ComfyUI 进程无响应，正在清理相关进程并重试…', 'warn');
        try {
            $('startProgress').style.display = 'block';
            $('startProgressBar').style.background = '#f39c12';
            $('startProgressText').textContent = '正在清理无响应进程…';
            $('comfyStatus').textContent = '正在清理无响应进程并重试…';
            $('comfyStatus').style.color = '#f39c12';
            $('comfyStatus').setAttribute('data-online', '0');
        } catch (e) {}
        killComfyProcesses(function (n, err) {
            if (n > 0) {
                log('✓ 已清理 ' + n + ' 个无响应的 ComfyUI 进程', 'ok');
            } else {
                log('⚠ 未找到可清理的 ComfyUI 进程，直接重试启动', 'warn');
            }
            setTimeout(function () {
                comfyRetrying = false;
                comfyStarting = false;
                comfyHung = false;
                resetComfyProcCache();
                refreshComfyButtons();
                startComfyUI(true);
            }, n > 0 ? 800 : 200);
        });
    }

    function startComfyUI(fromRetry) {
        comfyHung = false;
        hungProbeSeq++;
        resetComfyProcCache();
        refreshComfyButtons();
        try {
            log(fromRetry ? '→ 正在重新启动 ComfyUI…' : '→ 启动 ComfyUI…', 'info');

            // 显示进度条（绿色循环动画）
            $('startProgress').style.display = 'block';
            $('startProgressBar').style.background = '#4CAF50';
            $('startProgressText').textContent = '正在检测目录…';

            var comfyDir = $('comfyDir').value.trim() || '';
            var root = comfyDir.replace(/\//g, '\\');
            var workDir = root + '\\ComfyUI';
            var pyw = root + '\\python\\pythonw.exe';

            var fs = require('fs');

            // 检测 ComfyUI 目录是否存在
            if (!fs.existsSync(root)) {
                log('✗ 该目录地址没有发现 ComfyUI：' + root, 'err');
                $('startProgressText').textContent = '目录不存在';
                setTimeout(function () { $('startProgress').style.display = 'none'; }, 3000);
                return;
            }

            // 判断是独立部署（整合包）还是桌面版
            var inst = comfyInstall(root);
            // 用户可能填了内层目录，统一用识别出的真实根目录
            if (inst.root) root = inst.root;
            if (inst.workDir) workDir = inst.workDir;
            if (inst.mode === 'portable' && inst.exe) pyw = inst.exe;
            if (inst.mode === 'portable') {
                if (!fs.existsSync(workDir)) {
                    log('✗ 该目录地址没有发现 ComfyUI（缺少 ComfyUI 子目录）：' + workDir, 'err');
                    $('startProgressText').textContent = '缺少 ComfyUI 子目录';
                    setTimeout(function () { $('startProgress').style.display = 'none'; }, 3000);
                    return;
                }
                if (!fs.existsSync(pyw)) {
                    log('✗ 该目录地址没有发现 ComfyUI（缺少 python/pythonw.exe）：' + pyw, 'err');
                    $('startProgressText').textContent = '缺少 Python 环境';
                    setTimeout(function () { $('startProgress').style.display = 'none'; }, 3000);
                    return;
                }
            } else if (inst.mode === 'desktop' && !inst.exe) {
                log('✗ 该目录像桌面版 ComfyUI，但没找到启动程序（ComfyUI.exe）：' + root, 'err');
                $('startProgressText').textContent = '缺少 ComfyUI.exe';
                setTimeout(function () { $('startProgress').style.display = 'none'; }, 3000);
                return;
            } else if (!inst.mode) {
                log('✗ 该目录既不是独立部署（缺 python\\pythonw.exe）也不是桌面版（缺 ComfyUI.exe）：' + root, 'err');
                $('startProgressText').textContent = '未识别的 ComfyUI 目录';
                setTimeout(function () { $('startProgress').style.display = 'none'; }, 3000);
                return;
            }

            $('startProgressText').textContent = '正在发送启动命令…';
            comfyStarting = true;
            refreshComfyButtons();

            // 检测 git（仅独立部署需要，桌面版自带运行环境）
            var gitExe = '';
            var gitPaths = [
                root + '\\git\\bin\\git.exe',
                'C:\\Program Files\\Git\\cmd\\git.exe',
                'C:\\Program Files\\Git\\bin\\git.exe'
            ];
            for (var i = 0; i < gitPaths.length && inst.mode === 'portable'; i++) {
                if (fs.existsSync(gitPaths[i])) { gitExe = gitPaths[i]; break; }
            }

            // 用 PowerShell 启动
            var { execFile } = require('child_process');
            var psArgs = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command'];
            var psCmd = '';
            if (inst.mode === 'desktop') {
                // 桌面版：直接拉起 Electron 主程序，日志由它自己写
                psCmd = 'Start-Process -FilePath "' + inst.exe + '" -WorkingDirectory "' + root + '"';
            } else {
                if (gitExe) {
                    psCmd += '$env:GIT_PYTHON_GIT_EXECUTABLE="' + gitExe + '"; ';
                }
                psCmd += 'Start-Process -FilePath "' + pyw + '" ';
                psCmd += '-ArgumentList "main.py","--windows-standalone-build","--enable-cors","--disable-auto-launch" ';
                psCmd += '-WorkingDirectory "' + workDir + '" ';
                psCmd += '-RedirectStandardOutput "' + workDir + '\\comfyui_run.log" ';
                psCmd += '-RedirectStandardError "' + workDir + '\\comfyui_run_err.log" ';
                psCmd += '-WindowStyle Hidden';
            }
            psArgs.push(psCmd);

            execFile('powershell.exe', psArgs, { windowsHide: true });
            log(inst.mode === 'desktop'
                ? '✓ 已启动 ComfyUI 桌面版，正在等待服务就绪…'
                : '✓ 已发送启动命令，正在读取日志…', 'ok');
            $('startProgressText').textContent = '正在检索 ComfyUI 地址…';

            // 定期读取 ComfyUI 日志（只读取本次启动后的新增内容）
            var logPath = '';
            if (inst.mode === 'portable') {
                logPath = comfyDir.replace(/\//g, '/') + 'ComfyUI/user/comfyui.log';
            } else {
                // 桌面版日志：优先用已有的日志文件，没有就先占位（起来后由 logInterval 发现）
                var existingLogs = comfyLogFiles();
                logPath = existingLogs.length ? existingLogs[0] : '';
            }
            var baselineSize = (logPath && fs.existsSync(logPath)) ? fs.statSync(logPath).size : 0;
            var lastSize = baselineSize;

            var logInterval = setInterval(function () {
                try {
                    // 日志可能稍后才生成（桌面版常见），动态接管最新出现的日志文件
                    if (!logPath || !fs.existsSync(logPath)) {
                        var news = comfyLogFiles();
                        if (news.length) { logPath = news[0]; lastSize = 0; }
                        return;
                    }
                    var stat = fs.statSync(logPath);
                    if (stat.size < lastSize) lastSize = 0;  // 日志被轮转/清空，重新从头部读
                    if (stat.size === lastSize) return;
                    
                    var fd = fs.openSync(logPath, 'r');
                    var buf = Buffer.alloc(stat.size - lastSize);
                    fs.readSync(fd, buf, 0, buf.length, lastSize);
                    fs.closeSync(fd);
                    lastSize = stat.size;
                    
                    var newContent = buf.toString('utf8');
                    var lines = newContent.split('\n').filter(function (l) { return l.trim(); });
                    lines.forEach(function (line) {
                        // 根据日志内容更新文字（进度条保持循环动画）
                        var txt = '';
                        if (/\[START\] Security scan/i.test(line)) { txt = '安全扫描中…'; }
                        else if (/\[DONE\] Security scan/i.test(line)) { txt = '安全扫描完成'; }
                        else if (/Prestartup times for custom nodes/i.test(line)) { txt = '加载自定义节点…'; }
                        else if (/ComfyUI-Manager/i.test(line)) { txt = '加载 ComfyUI-Manager…'; }
                        else if (/torch|cuda|nvidia/i.test(line)) { txt = '初始化 CUDA…'; }
                        else if (/Model|Loading/i.test(line)) { txt = '加载模型…'; }
                        else if (/To see the GUI go to|Starting server/i.test(line)) { txt = '启动服务器…'; }

                        if (txt) {
                            $('startProgressText').textContent = txt;
                        }
                    });
                } catch (e) {}
            }, 1500);

            // 检测到连接成功后完成进度：地址以日志/常见端口自动检索，不依赖手填
            var statusInterval = setInterval(function () {
                autoDetectServer()
                    .then(function (base) {
                        $('startProgressText').textContent = '启动完成 · ' + base.replace(/^https?:\/\//, '');
                        log('✓ ComfyUI 已连接：' + base, 'ok');
                        setTimeout(function () { $('startProgress').style.display = 'none'; }, 2000);
                        clearInterval(statusInterval);
                        clearInterval(logInterval);
                        checkComfyStatus(true);
                    })
                    .catch(function () {});
            }, 2000);

            //  waited：独立部署 90 秒，桌面版冷启动更慢，给 180 秒
            setTimeout(function () {
                clearInterval(logInterval);
                clearInterval(statusInterval);
                comfyStarting = false;
                refreshComfyButtons();
                checkComfyStatus();
            }, inst.mode === 'desktop' ? 180000 : 90000);
        } catch (e) {
            comfyStarting = false;
            refreshComfyButtons();
            log('✗ 启动失败: ' + (e.message || e), 'err');
        }
    }

    // 启动前先快速确认端口是否被卡死进程占用，避免再拉起第二个实例
    $('btnStartComfy').onclick = function () {
        if (comfyStarting || comfyStopping || comfyRetrying) return;
        var online = false;
        try { online = $('comfyStatus') && $('comfyStatus').getAttribute('data-online') === '1'; } catch (e) {}
        if (online) {
            log('→ ComfyUI 已连接，无需重复启动', 'info');
            return;
        }
        if (comfyHung) { retryComfyUI(); return; }
        comfyStarting = true;
        refreshComfyButtons();
        probeAnyLocalComfyPort().then(function (listening) {
            comfyStarting = false;
            if (comfyStopping || comfyRetrying) return;
            if (listening) {
                setComfyHung(true);
                retryComfyUI();
            } else {
                startComfyUI(false);
            }
        });
    };

    $('btnStopComfy').onclick = function () {
        try {
            log('→ 结束 ComfyUI…', 'info');
            comfyStopping = true;
            comfyHung = false;
            hungProbeSeq++;
            refreshComfyButtons();

            // 立刻给出“正在结束”的状态，别让旧的“已连接”一直挂着
            try {
                $('comfyStatus').textContent = '正在结束 ComfyUI…';
                $('comfyStatus').style.color = '#f39c12';
                $('comfyStatus').setAttribute('data-online', '0');
            } catch (e) {}

            // 显示蓝色结束动画条
            $('startProgress').style.display = 'block';
            $('startProgressBar').style.background = '#2196F3';
            $('startProgressText').textContent = '正在结束…';

            // 结束进程：pythonw / python 都要认（.bat 启动的整合包用的是 python.exe）
            killComfyProcesses(function (n, err) {
                if (n > 0) {
                    log('✓ 已结束 ComfyUI（结束 ' + n + ' 个进程）', 'ok');
                    // 进程确实被杀掉了：立即给出“未连接”，不等异步探测
                    setStatusOffline('本地ComfyUI未连接');
                } else {
                    log('✗ 没有找到正在运行的 ComfyUI 进程（可能不是用本目录启动的，或已经退出了）', 'err');
                }
                comfyStopping = false;
                refreshComfyButtons();
                // 再按真实探测确认一次（服务确实没了就保持红色；如果还有别的实例则改回已连接）
                checkComfyStatus(true);
            });

            // 轮询检测是否已断开（直接打已知地址，比整轮自动检索快得多），断开即刷新状态
            var stopCheckCount = 0;
            var stopInterval = setInterval(function () {
                stopCheckCount++;
                timed(window.ComfyUI.resolve(getServer()), 2000, 'stop-ping')
                    .then(function () {
                        // 端口还在响应，继续等
                    }, function () {
                        clearInterval(stopInterval);
                        $('startProgress').style.display = 'none';
                        setStatusOffline('本地ComfyUI未连接');
                        checkComfyStatus(true);
                    });
                // 最多等 12 秒，超时强制隐藏并刷新
                if (stopCheckCount >= 8) {
                    clearInterval(stopInterval);
                    $('startProgress').style.display = 'none';
                    comfyStopping = false;
                    refreshComfyButtons();
                    checkComfyStatus(true);
                }
            }, 1500);
        } catch (e) {
            comfyStopping = false;
            refreshComfyButtons();
            $('startProgress').style.display = 'none';
            log('✗ 结束失败: ' + (e.message || e), 'err');
        }
    };

    // 自动检测 ComfyUI 连接状态：先试已知地址，失败则按日志/常见端口重新检索
    // 序号保证只有“最新一次检测”能改状态；busy 保证同一时刻只有一条链在跑（否则离线时多条慢链互相压制，状态看起来不刷新）
    var statusSeq = 0, statusBusy = false, statusStartedAt = 0, statusLastOkAt = 0;
    function timed(p, ms, msg) {
        return new Promise(function (res, rej) {
            var t = setTimeout(function () { rej(new Error(msg || 'timeout')); }, ms);
            p.then(function (v) { clearTimeout(t); res(v); },
                   function (e) { clearTimeout(t); rej(e); });
        });
    }
    // 直接把状态写成“未连接”（结束 ComfyUI 成功后立即反馈，不等异步探测）
    function setStatusOffline(txt) {
        try {
            $('comfyStatus').textContent = txt || '本地ComfyUI未连接';
            $('comfyStatus').style.color = '#e74c3c';
            $('comfyStatus').setAttribute('data-online', '0');
        } catch (e) {}
        comfyHung = false;
        hungProbeSeq++;
        resetComfyProcCache();
        refreshComfyButtons();
        diag('status direct offline: ' + (txt || ''));
    }
    function checkComfyStatus(force) {
        var now = Date.now();
        if (statusBusy && !force && (now - statusStartedAt) < 6500) return; // 上一轮还在跑就跳过这一拍
        statusBusy = true;
        statusStartedAt = now;
        var my = ++statusSeq;
        var done = false;
        var setStatus = function (txt, color, online, force) {
            if (done) return;
            done = true;
            // “坏消息”不受序号限制：任意一条链确认断开都应立刻写进 UI，
            // 否则慢链被新链顶掉后，offline 结论会被永远丢掉，状态就停在旧文字上
            if (!force && my !== statusSeq) return;
            statusBusy = false;
            try {
                $('comfyStatus').textContent = txt;
                $('comfyStatus').style.color = color;
                $('comfyStatus').setAttribute('data-online', online);
            } catch (e) {}
        };
        var markOk = function (base) {
            if (done) return;
            try { setServer(base); } catch (e) {}
            statusLastOkAt = Date.now();
            diag('status#' + my + ' ok ' + base);
            comfyHung = false;
            hungProbeSeq++;
            resetComfyProcCache();
            setStatus('本地ComfyUI已连接 · ' + String(base).replace(/^https?:\/\//, ''), '#27ae60', '1');
            if (comfyStarting) comfyStarting = false;
            refreshComfyButtons();
            // 若上次面板关闭时任务仍在运行，等 ComfyUI 上线后恢复任务运行态
            if (!taskBusy && !state.promptId && !restoredTaskWatcher && loadActiveTask()) {
                restoreActiveTask();
            }
        };
        var markBad = function () {
            diag('status#' + my + ' offline');
            if (comfyRetrying) {
                // 正在执行“清理卡死进程并重试”，保持重试状态，不让离线探测覆盖进度提示
                done = true;
                statusBusy = false;
                return;
            }
            // 任何链确认断开都直接写；但如果 4 秒内刚有链确认过在线，就别用旧结论把它盖掉
            var trust = Date.now() - statusLastOkAt > 4000 || my === statusSeq;
            if (comfyHung && !(comfyStarting || comfyStopping)) {
                setStatus('本地ComfyUI无响应（可点击重试）', '#e74c3c', '0', trust);
            } else {
                setStatus('本地ComfyUI未连接', '#e74c3c', '0', trust);
            }
            if (!(comfyStarting || comfyStopping)) refreshComfyHungByPort();
        };
        try {
            // 已知地址只给 3 秒；拖住就转去按日志/端口重新检索（检索本身再限 6 秒）
            var p = timed(window.ComfyUI.resolve(getServer()), 3000, 'ping');
            p.then(markOk, function () {
                return timed(autoDetectServer(), 6000, 'autodetect').then(markOk, markBad);
            });
            // 兜底：整轮 9 秒内必须给出结论，绝不让状态停在旧文字
            setTimeout(function () { if (!done) markBad(); }, 9000);
        } catch (e) {
            diag('status#' + my + ' throw ' + e);
            markBad();
        }
    }
    // 每3秒自动检测（首次检测放在设置恢复之后，才能读到 ComfyUI 目录）；面板重新可见时也立即刷一次
    setInterval(checkComfyStatus, 3000);
    try {
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) checkComfyStatus();
        });
    } catch (e) {}

    // ---------- 运行主流程 ----------
    // ---------- 批量任务（高清/放大类工作流） ----------
    var BATCH_IMG_RE = /\.(png|jpe?g|webp|bmp|gif|tif|tiff|psd)$/i;

    function batchBasename(p) { return String(p || '').split(/[\\/]/).pop(); }
    function batchDir(p) { var d = String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).slice(0, -1).join('/'); return d || '.'; }

    function batchListImages(dir, out) {
        try {
            var fs = require('fs');
            var names = fs.readdirSync(dir);
            names.forEach(function (n) {
                var p = dir.replace(/[\\/]+$/, '') + '/' + n;
                var st;
                try { st = fs.statSync(p); } catch (e) { return; }
                if (st.isDirectory()) { batchListImages(p, out); return; }
                if (BATCH_IMG_RE.test(n)) out.push(p);
            });
        } catch (e) {}
        return out;
    }

    function addBatchFiles(paths) {
        var seen = {};
        state.batch.files.forEach(function (f) { seen[f.file] = true; });
        var added = 0;
        (paths || []).forEach(function (p) {
            p = String(p || '').trim();
            if (!p || seen[p]) return;
            if (!BATCH_IMG_RE.test(p)) return;
            seen[p] = true;
            var b64 = window.PS.fsReadB64(p);
            state.batch.files.push({ file: p, b64: b64 });
            added++;
        });
        if (added) log('→ 批量列表新增 ' + added + ' 张，共 ' + state.batch.files.length + ' 张', 'info');
        renderBatchThumbs();
    }

    function renderBatchThumbs() {
        var list = $('batchList');
        if (!list) return;
        list.innerHTML = '';
        var files = state.batch.files;
        $('batchHint').style.display = files.length ? 'block' : 'none';
        if (!files.length) { list.style.display = 'none'; return; }
        list.style.display = 'grid';
        files.forEach(function (item, idx) {
            var box = document.createElement('div');
            box.className = 'batch-item';
            var thumb = item.b64 ? 'data:image/png;base64,' + item.b64
                : 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
            box.innerHTML =
                '<img src="' + thumb + '" alt="">' +
                '<div class="batch-name">' + (idx + 1) + '. ' + batchBasename(item.file) + '</div>' +
                '<button class="batch-remove" title="移除">✕</button>';
            box.querySelector('.batch-remove').onclick = function () {
                state.batch.files.splice(idx, 1);
                renderBatchThumbs();
            };
            list.appendChild(box);
        });
    }

    function applyBatchUI() {
        var on = !!state.batch.enabled;
        var pickFiles = $('btnPickBatchFiles'), pickFolder = $('btnPickBatchFolder');
        var clearBtn = $('btnBatchClear'), batchBtn = $('btnBatch');
        if (pickFiles) pickFiles.style.display = on ? 'flex' : 'none';
        if (pickFolder) pickFolder.style.display = on ? 'flex' : 'none';
        if (clearBtn) clearBtn.style.display = on ? 'flex' : 'none';
        if (batchBtn) {
            batchBtn.setAttribute('data-on', on ? '1' : '0');
            batchBtn.textContent = on ? '● 批量任务（已开）' : '批量任务';
            if (on) {
                batchBtn.style.setProperty('background', lockColor(), 'important');
                batchBtn.style.setProperty('color', '#ffffff', 'important');
                batchBtn.style.setProperty('border-color', lockColor(), 'important');
            } else {
                batchBtn.style.setProperty('background', '#2e9e5b', 'important');
                batchBtn.style.setProperty('color', '#ffffff', 'important');
                batchBtn.style.setProperty('border-color', '#2e9e5b', 'important');
            }
        }
        if ($('source')) $('source').disabled = on;
        if ($('importMode')) $('importMode').disabled = on;

        // 批量输出分辨率行：仅批量开启时显示
        var sizeRow = $('batchSizeRow');
        if (sizeRow) sizeRow.style.display = on ? 'grid' : 'none';

        // 批量开启：普通图像缩放控件（宽高输入 + 默认像素按钮）不可用，避免两套分辨率互相干扰
        ['imgResizeWidth', 'imgResizeHeight', 'btnImgResizeDefault'].forEach(function (id) {
            var el = $(id);
            if (!el) return;
            el.disabled = on;
            if (id !== 'btnImgResizeDefault') {
                el.readOnly = on;
                if (on) {
                    el.style.setProperty('cursor', 'not-allowed', 'important');
                    el.style.setProperty('color', currentThemeColors.textDim, 'important');
                } else {
                    el.style.removeProperty('cursor');
                    el.style.removeProperty('color');
                }
            }
        });
        if (!on) applyResizeLockUI('workflow');

        renderBatchThumbs();
    }

    function updateBatchArea(ownerTab) {
        var show = (ownerTab || activeTabName()) === 'workflow' && isNoMaskWorkflow(state.wfName);
        var area = $('batchArea');
        if (area) area.style.display = show ? 'block' : 'none';
        if (!show) state.batch.enabled = false;
        applyBatchUI();
    }

    $('btnBatch').onclick = function () {
        state.batch.enabled = !state.batch.enabled;
        if (!state.batch.enabled) {
            state.batch.files = [];
            renderBatchThumbs();
            log('→ 已关闭批量任务，已清空所选图片', 'info');
        } else {
            log('→ 已开启批量任务：请选择本地图片文件或文件夹', 'info');
        }
        applyBatchUI();
    };

    function handleBatchPick(res) {
        if (!res) return;
        if (res.indexOf('files|') === 0) {
            addBatchFiles(res.slice(6).split('|').filter(Boolean));
        } else {
            var m = /^(file|folder)\|(.*)$/.exec(res);
            if (m && m[1] === 'file') addBatchFiles([m[2]]);
            else if (m && m[1] === 'folder') addBatchFiles(batchListImages(m[2], []));
        }
    }

    $('btnPickBatchFiles').onclick = async function () {
        try {
            handleBatchPick(await psCmd('pick_batch_files'));
        } catch (e) {
            log('选择批量图片失败：' + (e && e.message ? e.message : e), 'err');
        }
    };

    $('btnPickBatchFolder').onclick = async function () {
        try {
            handleBatchPick(await psCmd('pick_batch_folder'));
        } catch (e) {
            log('选择批量图片失败：' + (e && e.message ? e.message : e), 'err');
        }
    };

    $('btnBatchClear').onclick = function () {
        state.batch.files = [];
        renderBatchThumbs();
        log('→ 已清空批量图片列表', 'info');
    };

    $('btnRun').onclick = function () {
        run();
    };

    // 提交前清理：剔除“无引用且非输出”的孤立节点（如断开的中文工具节点），避免 ComfyUI 因缺该节点类型而报错
    // 注意：输出/保存类节点（SaveImage / Image Saver / PreviewImage / Comparer 等）即使无引用也必须保留
    function cleanupWorkflow(wf) {
        var referenced = {};
        Object.keys(wf).forEach(function (k) {
            var node = wf[k];
            Object.keys(node.inputs || {}).forEach(function (iname) {
                var v = node.inputs[iname];
                var ref = (typeof v === 'string') ? v : (Array.isArray(v) ? v[0] : null);
                if (ref && wf[ref]) referenced[ref] = true;
            });
        });
        var removed = 0;
        Object.keys(wf).forEach(function (k) {
            var node = wf[k];
            var ct = node.class_type || '';
            var isOutput = /Save|Saver|Preview|Comparer|VideoCombine|Output/i.test(ct);
            if (!isOutput && !referenced[k]) { delete wf[k]; removed++; }
        });
        if (removed) log('（已清理 ' + removed + ' 个孤立非输出节点）', 'info');
        return wf;
    }

    var lastRunError = '';
    function run(tabHint) {
        // 批量任务分流：逐张处理本地图片，结果回存原目录，不写回 Photoshop（仅本地工作流标签页）
        if (state.batch.enabled && activeTabName() === 'workflow') {
            if (!state.batch.files.length) {
                lastRunError = '未选择图片';
                log('批量任务已开启，但还没有选择图片', 'err');
                setStatus('失败：' + lastRunError);
                return;
            }
            runBatch();
            return;
        }
        setBatchCounter(0, 0);
        setBusy(true);
        runCore(tabHint, null).then(function (ok) {
            setBusy(false);
            setProgress(0);
            if (lastRunError) setStatus('失败：' + lastRunError);
            else if (state.cancelling) setStatus('已取消');
            else if (ok === false) setStatus('失败：启动失败');
            else setStatus('空闲');
        }).catch(function (e) {
            setBusy(false);
            setProgress(0);
            lastRunError = briefFailureReason(e, '启动失败');
            log('✗ ' + (e && e.message ? e.message : e), 'err');
            setStatus('失败：' + lastRunError);
        });
    }

    async function runBatch() {
        var snapshot = state.batch.files.slice();
        var total = snapshot.length;
        var ok = 0, fail = 0;
        var failed = [];
        var lastBatchFail = '';
        state.cancelling = false;
        setBusy(true);
        setBatchCounter(1, total);
        for (var i = 0; i < total; i++) {
            if (state.cancelling) { log('→ 批量任务已取消', 'err'); break; }
            var item = snapshot[i];
            var outDir = batchDir(item.file);
            var outName = 'PS AI ' + String(i + 1).padStart(3, '0') + '.png';
            var outPath = outDir + '/' + outName;
            setBatchCounter(i + 1, total);
            log('==== 批量 ' + (i + 1) + '/' + total + '：' + batchBasename(item.file) + ' → ' + outName + ' ====', 'info');
            var passed = false;
            try {
                passed = await runCore(null, { file: item.file, b64: item.b64, outPath: outPath });
            } catch (e) {
                lastRunError = briefFailureReason(e, '任务失败');
                log('✗ ' + (e && e.message ? e.message : e), 'err');
                passed = false;
            }
            if (passed) ok++; else { fail++; failed.push(item); lastBatchFail = lastRunError || '任务失败'; }
        }
        log('→ 批量任务结束：成功 ' + ok + ' 张，失败 ' + fail + ' 张', fail ? 'err' : 'info');
        var wasCancelled = state.cancelling;
        state.cancelling = false;
        if (wasCancelled) {
            // 中途取消：保留全部已选图片，便于直接重试
            log('→ 已取消，保留全部所选图片', 'info');
        } else if (failed.length === 0) {
            // 全部成功：清空所选图片与缩略图
            state.batch.files = [];
            renderBatchThumbs();
            log('→ 全部成功，批量图片已自动清空', 'info');
        } else {
            // 部分失败：移除已成功的，保留失败项以便重试
            state.batch.files = failed;
            renderBatchThumbs();
            log('→ 已移除成功图片，保留失败图片 ' + failed.length + ' 张可重试', 'info');
        }
        setBatchCounter(0, 0);
        setBusy(false);
        setProgress(0);
        if (wasCancelled) setStatus('已取消');
        else if (fail > 0) setStatus((ok > 0 ? '部分失败：' : '失败：') + (lastBatchFail || '任务失败'));
        else setStatus('空闲');
    }

    async function runCore(tabHint, batchInput) {
        lastRunError = '';
        state.cancelling = false;
        var batchMode = !!(batchInput && batchInput.file);
        var server = getServer();
        var source = $('source').value;
        var importMode = $('importMode').value;

        // 实时绘画标签页：强制使用活动图层取图
        // 标签页由调用方明确传入（实时联动固定 livepaint），避免界面状态与运行上下文错位
        var activeTab = tabHint || activeTabName();
        if (activeTab === 'livepaint' && !batchMode) {
            source = 'active_layer';
        }

        if (!state.ctx) {
            lastRunError = '未选择工作流';
            log('请先在左侧选择一个内置工作流', 'err');
            setProgress(0);
            setStatus('失败：' + lastRunError);
            return false;
        }
        // 工作流含图片加载节点时必须选择取图模式，避免提交空图片导致 ComfyUI 校验失败
        if (!batchMode && source === 'none' && state.ctx.loadNodes && state.ctx.loadNodes.length) {
            lastRunError = '请选择取图模式';
            log('✗ 当前工作流需要取图，请选择取图模式', 'err');
            setProgress(0);
            setStatus('失败：' + lastRunError);
            return false;
        }
        state.promptId = null;
        setProgress(3);
        setStatus('准备中…');

        try {
                // 0. 解析可用地址并检测服务（地址不对就按日志/常见端口重新检索）
                log('→ 连接 ComfyUI …', 'info');
                server = await window.ComfyUI.resolve(server).catch(function () {
                    return autoDetectServer();
                });
                setServer(server);
                log('✓ ComfyUI 在线（' + server + '）', 'ok');

                // 0b. 用后端 schema 补齐自定义节点（node.inputs 未列出 widget 的节点），再转换工作流
                var ctx = state.ctx;
                if (state.graph) {
                    var needed = [];
                    (state.graph.nodes || []).forEach(function (n) {
                        var hasWidget = (n.inputs || []).some(function (i) { return !!i.widget; });
                        if (!hasWidget) needed.push(n.type);
                    });
                    needed = needed.filter(function (t, i) { return needed.indexOf(t) === i; });
                    if (needed.length) {
                        log('→ 拉取节点定义补全参数（' + needed.join('、') + '）…', 'info');
                        var schemas = await window.ComfyUI.fetchSchemas(server, needed);
                        try { ctx = window.Graph2API.convert(state.graph, schemas); state.ctx = ctx; } catch (e) { log('转换失败：' + e.message, 'err'); }
                    }
                }

                // 1. 取临时目录 + 连接 PS
                log('→ 连接 Photoshop …', 'info');
                var tempPath = await psCmd('temp');
                if (!tempPath) throw new Error('取不到 PS 临时目录');
                log('✓ PS 在线（临时目录 ' + tempPath + '）', 'ok');

                // 2. 取主图（批量模式直接读本地文件；否则从 PS 捕获，文生图模式跳过）
                var stamp = Date.now();
                var upName = '';
                var saved = '';
                var b64 = '';
                state.captureOffset = { x: null, y: null, w: null, h: null };
                if (batchMode) {
                    b64 = batchInput.b64 || window.PS.fsReadB64(batchInput.file);
                    if (!b64) throw new Error('读取批量图片失败：' + batchInput.file);
                    upName = 'ps_batch_' + stamp + '_' + Math.random().toString(36).slice(2, 8) + '.png';
                    log('→ 上传批量图片：' + batchBasename(batchInput.file), 'info');
                    saved = await window.ComfyUI.uploadImage(server, b64, upName);
                    if (!saved) throw new Error('上传图片失败');
                    log('✓ 已上传 ' + saved, 'ok');
                } else if (source !== 'none') {
                    var inFile = tempPath + '/ps_in_' + stamp + '.jpg';
                    log('→ 从 PS 捕获（' + source + '）…', 'info');
                    var keepSel = (source === 'selected_area' && importMode === 'paste_in_place') ? true : false;
                    var capRet = await psCmd('capture', source, inFile, keepSel);
                    log('✓ 已捕获到 ' + inFile, 'ok');
                    // 解析捕获来源的左上角坐标与原始尺寸，供“就地粘贴”原位回写并缩放到一致大小
                    var offset = { x: null, y: null, w: null, h: null };
                    var m = /\|x=(-?[\d.]+)\|y=(-?[\d.]+)/.exec(capRet);
                    if (m) { offset.x = parseFloat(m[1]); offset.y = parseFloat(m[2]); }
                    var m2 = /\|w=(-?[\d.]+)\|h=(-?[\d.]+)/.exec(capRet);
                    if (m2) { offset.w = parseFloat(m2[1]); offset.h = parseFloat(m2[2]); }
                    state.captureOffset = offset;

                    // 3. 读取为 base64 并上传
                    if (!window.PS.fsAvailable()) { throw new Error('面板无法读写本地文件（需支持 Node fs 或 cep.fs）'); }
                    b64 = window.PS.fsReadB64(inFile);
                    if (!b64) throw new Error('读取捕获文件失败');
                    upName = 'ps_capture_' + stamp + '.png';
                    log('→ 上传到 ComfyUI …', 'info');
                    saved = await window.ComfyUI.uploadImage(server, b64, upName);
                    if (!saved) throw new Error('上传图片失败');
                    log('✓ 已上传 ' + saved, 'ok');
                } else {
                    log('→ 文生图模式，跳过取图', 'info');
                }

                // 3b. 准备参考图数据（先捕获/读取，暂存，等 workflow 定义后写入）
                var refImageData = [];
                if (state.refImages && state.refImages.length) {
                    for (var ri = 0; ri < state.refImages.length; ri++) {
                        var ref = state.refImages[ri];
                        var refB64 = '';
                        var refName = '';
                        if (ref.src === 'choose_layer' && ref.layerName) {
                            var refFile2 = tempPath + '/ps_ref_' + stamp + '_' + ri + '.jpg';
                            log('→ 捕获参考图' + (ri + 1) + '（图层: ' + ref.layerName + '）…', 'info');
                            await psCmd('capture_layer', ref.layerName, refFile2);
                            refB64 = window.PS.fsReadB64(refFile2);
                            refName = 'ps_ref_' + stamp + '_' + ri + '.jpg';
                        } else if (ref.src === 'paste_file' && ref.file) {
                            log('→ 读取参考图' + (ri + 1) + '：' + ref.file, 'info');
                            refB64 = window.PS.fsReadB64(ref.file);
                            refName = 'ps_ref_' + stamp + '_' + ri + '_' + ref.file.split(/[\\/]/).pop();
                        } else {
                            log('→ 参考图' + (ri + 2) + '未设置来源，跳过', 'info');
                        }
                        if (refB64) {
                            refImageData.push({ nodeId: ref.nodeId, b64: refB64, name: refName, idx: ri });
                        }
                    }
                }

                // 4. 改写工作流输入、清理孤立节点，并提交
                var workflow = JSON.parse(JSON.stringify(ctx.api));
                cleanupWorkflow(workflow);

                // 主图节点（第一个 LoadImage）总是替换，避免工作流自带的无效文件名导致验证失败
                var primaryOverrideNodes = resolveOverrideNodes(ctx);
                if (source !== 'none' && saved) {
                    primaryOverrideNodes.forEach(function (nid) {
                        if (workflow[nid] && isImageLoaderType(workflow[nid].class_type)) {
                            workflow[nid].inputs.image = saved;
                        }
                        // Painter 节点：替换 mask 字段（画布图像）
                        if (workflow[nid] && workflow[nid].class_type === 'Painter') {
                            workflow[nid].inputs.mask = saved;
                        }
                    });
                    // 通用化修复：强制遍历所有节点，找到 Painter 节点并替换 mask 输入
                    for (var pid in workflow) {
                        if (workflow[pid] && workflow[pid].class_type === 'Painter') {
                            workflow[pid].inputs.mask = saved;
                        }
                    }
                }

                // 4a. 遮罩画笔：把涂抹区域上传为遮罩，并接入工作流的遮罩输入
                if (maskState.painted && maskState.targets.length) {
                    // 遮罩必须与实际上传的图片像素尺寸一致，优先用图片真实尺寸
                    var maskSize = null;
                    try {
                        var capB64 = (typeof b64 !== 'undefined') ? b64 : null;
                        if (capB64) maskSize = await imageSizeOfB64(capB64);
                    } catch (e0) {}
                    var mw = maskSize && maskSize.w;
                    var mh = maskSize && maskSize.h;
                    if (!mw || !mh) {
                        if (source === 'selected_area' && state.captureOffset && state.captureOffset.w) {
                            mw = state.captureOffset.w;
                            mh = state.captureOffset.h;
                        } else {
                            var docSz = null;
                            try { docSz = parseDocSize(await psCmd('doc_size')); } catch (e2) {}
                            if (docSz) { mw = docSz.w; mh = docSz.h; }
                        }
                    }
                    if (!mw || !mh) { mw = maskState.imgW; mh = maskState.imgH; }
                    var maskB64 = exportMaskB64(mw, mh);
                    if (maskB64) {
                        var maskSaved = await window.ComfyUI.uploadImage(server, maskB64, 'ps_mask_' + stamp + '.png');
                        if (maskSaved) {
                            var maxNodeId = 0;
                            for (var wid in workflow) {
                                var wi = parseInt(wid, 10);
                                if (!isNaN(wi) && wi > maxNodeId) maxNodeId = wi;
                            }
                            var maskLoadId = String(maxNodeId + 1);
                            var maskToMaskId = String(maxNodeId + 2);
                            workflow[maskLoadId] = { class_type: 'LoadImage', inputs: { image: maskSaved } };
                            workflow[maskToMaskId] = { class_type: 'ImageToMask', inputs: { image: [maskLoadId, 0], channel: 'red' } };
                            var maskApplied = 0;
                            maskState.targets.forEach(function (t) {
                                if (workflow[t.nodeId] && workflow[t.nodeId].inputs) {
                                    workflow[t.nodeId].inputs[t.input] = [maskToMaskId, 0];
                                    maskApplied++;
                                }
                            });
                            log('✓ 遮罩已上传并接入 ' + maskApplied + ' 处遮罩输入（' + Math.round(mw) + 'x' + Math.round(mh) + '）', 'ok');
                        } else {
                            log('⚠ 遮罩上传失败，本次沿用工作流原有遮罩', 'warn');
                        }
                    }
                } else if (maskState.targets.length && !maskState.painted) {
                    log('→ 未涂抹遮罩，沿用工作流原有遮罩', 'info');
                }

                // 4b. 上传参考图并写入工作流
                for (var rd = 0; rd < refImageData.length; rd++) {
                    var rd2 = refImageData[rd];
                    var refSaved = await window.ComfyUI.uploadImage(server, rd2.b64, rd2.name);
                    if (refSaved && workflow[rd2.nodeId] && isImageLoaderType(workflow[rd2.nodeId].class_type)) {
                        workflow[rd2.nodeId].inputs.image = refSaved;
                        log('✓ 参考图' + (rd2.idx + 2) + '已上传到节点 ' + rd2.nodeId, 'ok');
                    }
                }

                // 4b2. 空参考图节点自动用主图图像填充（避免工作流自带的无效临时文件，不删除节点）
                if (state.refImages && state.refImages.length) {
                    for (var ri = 0; ri < state.refImages.length; ri++) {
                        var ref = state.refImages[ri];
                        var isSet = ref.src === 'choose_layer' || ref.src === 'paste_file';
                        if (!isSet && workflow[ref.nodeId] && isImageLoaderType(workflow[ref.nodeId].class_type)) {
                            if (saved) {
                                workflow[ref.nodeId].inputs.image = saved;
                                log('→ 参考图' + (ri + 2) + '为空，自动用主图填充节点 ' + ref.nodeId, 'info');
                            } else {
                                // 主图也没有时，用占位图填充
                                var placeholderB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
                                var phSaved = await window.ComfyUI.uploadImage(server, placeholderB64, 'placeholder_' + ref.nodeId + '.png');
                                if (phSaved) {
                                    workflow[ref.nodeId].inputs.image = phSaved;
                                    log('→ 参考图' + (ri + 2) + '为空，用占位图填充节点 ' + ref.nodeId, 'info');
                                }
                            }
                        }
                    }
                }

                // 4c. 上传参考视频
                if (state.refVideos && state.refVideos.length) {
                    for (var rvi = 0; rvi < state.refVideos.length; rvi++) {
                        var rv = state.refVideos[rvi];
                        if (!rv.file) {
                            // 参考视频未设置时，删除该节点本身及其直接下游依赖（如 GetVideoComponents），但不递归删除所有下游
                            if (workflow[rv.nodeId]) {
                                log('→ 参考视频' + (rvi + 1) + '未设置，删除节点 ' + rv.nodeId, 'info');
                                // 收集直接下游节点（只走一层，避免把主输出也删掉）
                                var directDownstream = {};
                                Object.keys(workflow).forEach(function (otherId) {
                                    var other = workflow[otherId];
                                    if (!other.inputs) return;
                                    Object.keys(other.inputs).forEach(function (k) {
                                        var v = other.inputs[k];
                                        if (Array.isArray(v) && String(v[0]) === String(rv.nodeId)) {
                                            directDownstream[otherId] = 1;
                                        }
                                    });
                                });
                                // 只删除直接下游中明显依赖视频的节点（如 GetVideoComponents），其他节点只断开连接
                                Object.keys(directDownstream).forEach(function (nid) {
                                    var node = workflow[nid];
                                    if (node && /Video|video/i.test(node.class_type)) {
                                        // 是视频处理节点，删除
                                        delete workflow[nid];
                                        log('→ 已删除视频依赖节点 ' + nid, 'info');
                                        // 断开其他节点对它的连接
                                        Object.keys(workflow).forEach(function (otherId) {
                                            var other = workflow[otherId];
                                            if (!other.inputs) return;
                                            Object.keys(other.inputs).forEach(function (k) {
                                                var v = other.inputs[k];
                                                if (Array.isArray(v) && String(v[0]) === String(nid)) {
                                                    delete other.inputs[k];
                                                }
                                            });
                                        });
                                    } else {
                                        // 不是视频处理节点，只断开连接（不删除）
                                        Object.keys(node.inputs).forEach(function (k) {
                                            var v = node.inputs[k];
                                            if (Array.isArray(v) && String(v[0]) === String(rv.nodeId)) {
                                                delete node.inputs[k];
                                            }
                                        });
                                    }
                                });
                                // 删除 LoadVideo 节点本身
                                delete workflow[rv.nodeId];
                            }
                            continue;
                        }
                        log('→ 读取参考视频' + (rvi + 1) + '：' + rv.file, 'info');
                        var rvB64 = window.PS.fsReadB64(rv.file);
                        if (rvB64) {
                            var rvName = 'ps_ref_video_' + stamp + '_' + rvi + '_' + rv.file.split(/[\\/]/).pop();
                            var rvSaved = await window.ComfyUI.uploadImage(server, rvB64, rvName);
                            if (rvSaved && workflow[rv.nodeId]) {
                                if (workflow[rv.nodeId].inputs.video !== undefined) {
                                    workflow[rv.nodeId].inputs.video = rvSaved;
                                } else if (workflow[rv.nodeId].inputs.video_file !== undefined) {
                                    workflow[rv.nodeId].inputs.video_file = rvSaved;
                                } else if (workflow[rv.nodeId].inputs.file !== undefined) {
                                    workflow[rv.nodeId].inputs.file = rvSaved;
                                }
                                log('✓ 参考视频' + (rvi + 1) + '已上传到节点 ' + rv.nodeId, 'ok');
                            }
                        }
                    }
                }

                // 若填了提示词，则写入所选/自定义 CLIPTextEncode 节点的 text
                var activeTabForPrompt = activeTabName();
                var promptText = '';
                if (activeTabForPrompt === 'livepaint') {
                    // 实时绘画标签页：使用实时绘画的提示词
                    promptText = $('livepaintPrompt').value.trim();
                } else {
                    // 本地工作流标签页：使用本地工作流的提示词
                    promptText = $('promptText').value.trim();
                }
                if (promptText) {
                    // 自定义节点 ID 优先于下拉选择
                    var ptarget = $('promptNodeCustom').value.trim() || $('promptSel').value;
                    if (ptarget === 'auto') {
                        var prim2 = window.Graph2API.primarySave(ctx);
                        var ps = window.Graph2API.promptSourcesOf(ctx, prim2);
                        ptarget = ps.length ? ps[ps.length - 1] : (window.Graph2API.listPromptNodes(ctx)[0] || null);
                    }
                    var pnode = ptarget && workflow[ptarget];
                    // 找文本输入字段：优先 text，其次 prompt/positive/negative 等字符串字段
                    var textField = null;
                    if (pnode && pnode.inputs) {
                        if ('text' in pnode.inputs) textField = 'text';
                        else {
                            for (var k in pnode.inputs) {
                                if (typeof pnode.inputs[k] === 'string' && !/^(image|filename|model|clip|vae|unet|lora|ckpt)/i.test(k)) {
                                    textField = k; break;
                                }
                            }
                        }
                    }
                    if (pnode && textField && Array.isArray(pnode.inputs[textField])) {
                        // 文本由上游节点（如反推提示词节点）提供，本次不覆盖
                        log('→ 提示词由上游节点自动生成，本次跳过写入提示词', 'info');
                    } else if (pnode && textField) {
                        workflow[ptarget].inputs[textField] = promptText;
                        log('→ 已写入提示词到节点 ' + ptarget + '（' + pnode.class_type + '，字段 ' + textField + '）', 'info');
                    } else {
                        log('⚠ 未找到可写入提示词的节点（' + ptarget + '），本次跳过提示词', 'warn');
                    }
                }

                // 写入外补画板参数
                if (state.outpaintNode && workflow[state.outpaintNode]) {
                    var opNode = workflow[state.outpaintNode];
                    // 直接使用输入框的值，不经过换算
                    opNode.inputs.left = parseInt($('outpaintLeft').value) || 0;
                    opNode.inputs.top = parseInt($('outpaintTop').value) || 0;
                    opNode.inputs.right = parseInt($('outpaintRight').value) || 0;
                    opNode.inputs.bottom = parseInt($('outpaintBottom').value) || 0;
                    opNode.inputs.feathering = parseInt($('outpaintFeather').value) || 40;
                    log('→ 已写入外补画板参数到节点 ' + state.outpaintNode, 'info');
                }

                // 写入相机机位（Multiangle Camera 节点）
                if (state.cameraNode && workflow[state.cameraNode]) {
                    var camNode = workflow[state.cameraNode];
                    var camV = readCameraUI();
                    camNode.inputs.horizontal_angle = camV.horizontal;
                    camNode.inputs.vertical_angle = camV.vertical;
                    camNode.inputs.zoom = camV.zoom;
                    log('→ 已写入相机机位到节点 ' + state.cameraNode + '（水平 ' + camV.horizontal + '°，垂直 ' + camV.vertical + '°，缩放 ' + camV.zoom.toFixed(1) + '）', 'info');
                }

                // 写入重绘幅度：仅“图像重绘 / 洗图”类工作流（本地工作流标签页），
                // 数值写到降噪（denoise）：采样器自身的 denoise，或它连线的 Scheduler / 数值节点的降噪字段
                var dnSubmitTab = (tabHint === 'livepaint' || activeTabName() === 'livepaint') ? 'livepaint' : 'workflow';
                var dnSubmitWf = (state.wfNameByTab && state.wfNameByTab[dnSubmitTab]) || state.wfName;
                if (dnSubmitTab === 'workflow' && isDenoiseWorkflow(dnSubmitWf)) {
                    var dnT = findDenoiseTargets(workflow);
                    if (!dnT.length) {
                        log('⚠ 当前工作流未找到降噪（denoise）参数，本次不写入重绘幅度', 'warn');
                    } else {
                        var dnVal = readDenoiseUI();
                        workflow[dnT[0].nodeId].inputs[dnT[0].key] = dnVal;
                        log('→ 已写入重绘幅度 ' + dnVal + ' → 节点 ' + dnT[0].nodeId + ' 的 ' +
                            dnT[0].key + '（' + (dnT[0].cls || '') + '）', 'info');
                    }
                }

                // 写入图像缩放参数：以“启动任务时所处的标签页”为准（此刻重新读一次当前页面），
                // 该页自己的节点、开关、宽高各用各的，绝不借用另一个标签页的设置
                var currentPageTab = activeTabName();
                var resizeTabKey = (tabHint === 'livepaint' || currentPageTab === 'livepaint') ? 'livepaint' : 'workflow';
                log('→ 图像缩放上下文：标签页=' + resizeTabKey +
                    '，uiTab=' + state.uiTab +
                    '，默认像素(本地工作流)=' + (resizeIsLocked('workflow') ? '开' : '关') +
                    '，默认像素(实时绘画)=' + (resizeIsLocked('livepaint') ? '开' : '关') +
                    '，默认像素(批量)=' + (batchResizeIsLocked() ? '开' : '关') +
                    '，提交工作流=' + (state.wfName || '-'), 'info');
                state.imgResizeNodeByTab = state.imgResizeNodeByTab || { workflow: null, livepaint: null };
                var resizeNodeId = state.imgResizeNodeByTab[resizeTabKey];
                // 兜底：状态里没有、或该 ID 不在本次提交的工作流里，就按本次提交的工作流重新检测一次
                if (!resizeNodeId || !workflow[resizeNodeId]) {
                    var detectedResize = detectResizeNodeId(workflow);
                    if (!detectedResize) {
                        // 再兜底：只要工作流里存在 ImageResize+ 且它确实是图像节点，也让它参与运算
                        for (var rnScan in workflow) {
                            if (workflow[rnScan] && workflow[rnScan].class_type === 'ImageResize+') { detectedResize = rnScan; break; }
                        }
                    }
                    if (detectedResize) {
                        resizeNodeId = detectedResize;
                        state.imgResizeNodeByTab[resizeTabKey] = detectedResize;
                        if (resizeTabKey === 'livepaint') {
                            var liveAreaEl = $('liveImgResizeArea');
                            if (liveAreaEl) liveAreaEl.style.display = 'block';
                        }
                        log('→ 运行时补检到图像缩放节点 ' + detectedResize + '（' + resizeTabKey + '）', 'info');
                    } else {
                        resizeNodeId = null;
                    }
                }
                if (resizeNodeId && !workflow[resizeNodeId]) resizeNodeId = null;
                if (!resizeNodeId) {
                    log('⚠ 当前标签页的工作流未检测到图像缩放（ImageResize+）节点，本次不做尺寸缩放', 'warn');
                }
                if (resizeNodeId && workflow[resizeNodeId]) {
                    if (batchMode) {
                        // 批量模式：启用「默认像素」则旁路图像缩放节点，否则直接写入批量输出分辨率
                        if (batchResizeIsLocked()) {
                            var bpB = bypassResizeNode(workflow, resizeNodeId);
                            if (bpB.ok) {
                                log('→ 已启用默认像素（批量任务）：图像缩放节点 ' + resizeNodeId + ' 不参与运算（' + bpB.count + ' 处连线直通原图）', 'info');
                            } else {
                                log('⚠ 批量图像缩放节点无法旁路（' + bpB.reason + '），本次沿用工作流原有尺寸', 'warn');
                            }
                        } else {
                            var bSize = getBatchResizeSize();
                            if (!(bSize.w > 0) || !(bSize.h > 0)) {
                                var fbSize = null;
                                if (b64) { try { fbSize = await imageSizeOfB64(b64); } catch (e) {} }
                                if (fbSize) bSize = fbSize;
                            }
                            var rsNode = workflow[resizeNodeId];
                            rsNode.inputs.width = bSize.w;
                            rsNode.inputs.height = bSize.h;
                            log('→ 批量输出分辨率写入节点 ' + resizeNodeId + '（' + bSize.w + 'x' + bSize.h + '）', 'info');
                        }
                    } else if (resizeIsLocked(resizeTabKey)) {
                        var bp = bypassResizeNode(workflow, resizeNodeId);
                        if (bp.ok) {
                            log('→ 已启用默认像素（' + (resizeTabKey === 'livepaint' ? '实时绘画' : '本地工作流') + '）：图像缩放节点 ' + resizeNodeId + ' 不参与运算（' + bp.count + ' 处连线直通原图）', 'info');
                        } else {
                            log('⚠ 图像缩放节点无法旁路（' + bp.reason + '），本次沿用工作流原有尺寸', 'warn');
                        }
                    } else {
                        // 取消“默认像素”时节点必须参与运算：直接使用当前标签页输入框里的宽高；
                        // 输入框为空/无效时才兜底：批量模式优先取输入图尺寸，否则回读 PS 画布尺寸
                        var rsSize = getResizeSize();
                        if (!(rsSize.w > 0) || !(rsSize.h > 0)) {
                            var fbSize = null;
                            if (batchMode && b64) {
                                try { fbSize = await imageSizeOfB64(b64); } catch (e) {}
                            }
                            if (!fbSize) {
                                try {
                                    var sizeStr = await psCmd('doc_size');
                                    fbSize = parseDocSize(sizeStr);
                                } catch (e) {}
                            }
                            if (fbSize) {
                                rsSize = fbSize;
                                setResizeSize(rsSize.w, rsSize.h, resizeTabKey);
                            }
                        }
                        var rsNode = workflow[resizeNodeId];
                        rsNode.inputs.width = rsSize.w;
                        rsNode.inputs.height = rsSize.h;
                        log('→ 已写入图像缩放到节点 ' + resizeNodeId + '（' + rsNode.inputs.width + 'x' + rsNode.inputs.height + '）', 'info');
                    }
                }

                // 生成批次：仅本地工作流面板显示该控件时写入，实时绘画不借用此设置
                if (resizeTabKey === 'workflow') {
                    var genBatchAreaRun = $('genBatchArea');
                    if (genBatchAreaRun && genBatchAreaRun.style.display !== 'none') {
                        var gbRunTargets = findBatchCountTargets(workflow);
                        if (gbRunTargets.length) {
                            var gbRun = gbRunTargets[0];
                            var gbRunVal = readGenBatchUI();
                            workflow[gbRun.nodeId].inputs[gbRun.key] = gbRunVal;
                            log('→ 已写入生成批次 ' + gbRunVal + ' → 节点 ' + gbRun.nodeId +
                                ' 的 ' + gbRun.key + (gbRun.direct ? '' : '（由连线源头写入）'), 'info');
                        } else {
                            log('⚠ 运行时未找到可写入的批次节点，本次沿用工作流原批次', 'warn');
                        }
                    }
                }

                // 若开了“随机种子”：提交前随机化采样器种子，强制重新生成，
                // 避免相同选区+相同种子命中 ComfyUI 节点缓存，导致“几秒完成但没真跑”
                var seedEl = $('randomSeed');
                if (seedEl && seedEl.checked) {
                    var seedChanged = window.Graph2API.randomizeSeeds(workflow);
                    if (seedChanged) log('→ 已随机化 ' + seedChanged + ' 个采样器种子（强制重新生成）', 'info');
                }

                // 写入分辨率参数
                if (state.resolutionNode && workflow[state.resolutionNode]) {
                    var aspectVal = $('aspectRatioSel').value;
                    var megaVal = parseFloat($('megapixelsSel').value);
                    if (workflow[state.resolutionNode].inputs.aspect_ratio !== undefined) {
                        workflow[state.resolutionNode].inputs.aspect_ratio = aspectVal;
                    }
                    if (workflow[state.resolutionNode].inputs.megapixels !== undefined) {
                        workflow[state.resolutionNode].inputs.megapixels = megaVal;
                    }
                    log('→ 已写入分辨率：' + aspectVal + ' / ' + megaVal + 'MP（节点 ' + state.resolutionNode + '）', 'info');
                }

                // 5. 先建立 WebSocket 跟踪（等连接打开或 3 秒兜底），再提交 prompt
                state.lastPreview = null;
                var totalNodes = Object.keys(workflow).length;
                var doneNodes = 0;
                var clientId = 'ps-panel-' + stamp;
                window.__stopTrack = function () {};
                try {
                    var trackObj = await window.ComfyUI.trackProgress(server, clientId, function (msg) {
                        // 处理二进制帧（采样器实时预览图像）
                        if (msg.type === 'preview_image' && msg.data && msg.data.blob) {
                            var activeTabPI = activeTabName();
                            if (activeTabPI === 'livepaint') {
                                msg.data.blob.arrayBuffer().then(function (buffer) {
                                    // 搜索 JPEG 开头（FF D8 FF）
                                    var bytes = new Uint8Array(buffer);
                                    var jpegOffset = -1;
                                    for (var i = 0; i < Math.min(bytes.length - 2, 100); i++) {
                                        if (bytes[i] === 0xFF && bytes[i+1] === 0xD8 && bytes[i+2] === 0xFF) {
                                            jpegOffset = i;
                                            break;
                                        }
                                    }
                                    if (jpegOffset >= 0) {
                                        var imgData = buffer.slice(jpegOffset);
                                        var blob = new Blob([imgData], { type: 'image/jpeg' });
                                        var reader = new FileReader();
                                        reader.onloadend = function () {
                                            state.lastPreview = reader.result;
                                            var canvas = $('livepaintCanvas');
                                            canvas.innerHTML = '<img src="' + reader.result + '" style="width:100%;height:100%;object-fit:contain;" />';
                                        };
                                        reader.readAsDataURL(blob);
                                    }
                                });
                            }
                            return;
                        }
                        if (msg.type === 'progress' && msg.data && msg.data.max) {
                            var nodeBase = Math.min(85, (doneNodes / totalNodes) * 85);
                            var pct = nodeBase + (msg.data.value / msg.data.max) * (88 - nodeBase);
                            setProgress(Math.min(92, pct));
                            setStatus('采样中 ' + msg.data.value + ' / ' + msg.data.max);
                        } else if (msg.type === 'executing' && msg.data) {
                            if (msg.data.node === 0) {
                                setProgress(95); setStatus('收尾…');
                            } else {
                                doneNodes++;
                                var nodeId = String(msg.data.node);
                                var nodeInfo = (state.ctx && state.ctx.api[nodeId]) || (workflow[nodeId]);
                                var type = nodeInfo ? nodeInfo.class_type : nodeId;
                                var pct = Math.min(88, (doneNodes / totalNodes) * 85);
                                setProgress(pct);
                                setStatus('[' + doneNodes + '/' + totalNodes + '] ' + type);
                            }
                        } else if (msg.type === 'execution_success') {
                            setProgress(98); setStatus('完成');
                        } else if (msg.type === 'execution_error') {
                            // 生成失败，强制停止实时联动
                            log('✗ ComfyUI 执行出错，已停止实时联动', 'err');
                            if (liveSyncTimer) {
                                clearInterval(liveSyncTimer);
                                liveSyncTimer = null;
                                liveSyncToken++;
                                lastB64Hash = '';
                                $('btnLivePaintSync').textContent = '🔴 启动实时联动';
                                $('btnLivePaintSync').classList.remove('btn-danger');
                                syncRunButtonState();
                            }
                            throw new Error('ComfyUI 执行出错');
                        } else if (msg.type === 'executed' && msg.data && msg.data.output && msg.data.output.images) {
                            // 实时绘画标签页：实时显示 K采样器 (Efficient) 节点的预览图像
                            var activeTab = activeTabName();
                            if (activeTab === 'livepaint') {
                                var nodeId = String(msg.data.node);
                                msg.data.output.images.forEach(function (im) {
                                    if (im && im.filename) {
                                        var imgUrl = server + '/view?filename=' + encodeURIComponent(im.filename) +
                                                    '&subfolder=' + encodeURIComponent(im.subfolder || '') +
                                                    '&type=' + encodeURIComponent(im.type || 'output');
                                        // 使用 fetch 下载图像并转换为 base64（避免 CORS）
                                        fetch(imgUrl)
                                            .then(function (r) { return r.blob(); })
                                            .then(function (blob) {
                                                var reader = new FileReader();
                                                reader.onloadend = function () {
                                                    state.lastPreview = reader.result;
                                                    var canvas = $('livepaintCanvas');
                                                    canvas.innerHTML = '<img src="' + reader.result + '" style="width:100%;height:100%;object-fit:contain;" />';
                                                };
                                                reader.readAsDataURL(blob);
                                            })
                                            .catch(function (e) {
                                                log('→ 图像加载失败: ' + e.message, 'error');
                                            });
                                    }
                                });
                            } else {
                                // 其他标签页：只保存最后一个预览图像
                                msg.data.output.images.forEach(function (im) {
                                    if (im && im.filename) {
                                        state.lastPreview = server + '/view?filename=' + encodeURIComponent(im.filename) +
                                                          '&subfolder=' + encodeURIComponent(im.subfolder || '') +
                                                          '&type=' + encodeURIComponent(im.type || 'output');
                                    }
                                });
                            }
                        }
                    });
                    window.__stopTrack = trackObj.stop;
                } catch (e) {}

                log('→ 提交工作流「' + state.wfName.replace(/\.json$/i, '') + '」（替换图片节点 ' + (source !== 'none' ? primaryOverrideNodes.join(',') : '无（文生图）') + '）…', 'info');
                var promptId = await window.ComfyUI.queuePrompt(server, workflow, clientId, { workflow: state.graph, prompt: workflow });
                state.promptId = promptId;
                saveActiveTask({
                    promptId: promptId,
                    clientId: clientId,
                    server: server,
                    startedAt: stamp,
                    submitAt: Date.now(),
                    tab: activeTab,
                    wfName: state.wfName || '',
                    totalNodes: totalNodes,
                    stamp: stamp,
                    importMode: importMode,
                    source: source,
                    captureOffset: state.captureOffset || { x: null, y: null, w: null, h: null },
                    saveNodes: (ctx && ctx.saveNodes) || [],
                    batchMode: !!batchMode,
                    batchOutPath: (batchInput && batchInput.outPath) || '',
                    wfDir: state.wfDir || ''
                });
                log('✓ 已提交，任务号 ' + promptId, 'ok');
                setProgress(10); setStatus('排队/执行中…');

                // 6. 等待结果（轮询兜底：WS 没消息时按时间推进进度条）
                log('→ 生成中（可切回 ComfyUI 查看进度，或点“取消任务”）…', 'info');
                var runStart = Date.now();
                var entry = await window.ComfyUI.waitResult(server, promptId, function () {
                    var elapsed = (Date.now() - runStart) / 1000;
                    if (doneNodes === 0) {
                        var timePct = Math.min(90, 10 + (elapsed / 60) * 80);
                        setProgress(timePct);
                        setStatus('生成中… 已等待 ' + Math.round(elapsed) + 's');
                    }
                }, 1200000, function () { return state.cancelling; });
                setProgress(96);
                log('✓ 生成完成', 'ok');

                // 7. 收集结果并写回 PS
                var results = await window.ComfyUI.collectResults(server, entry, ctx.saveNodes);

                // 实时绘画标签页：直接从 history 输出中获取最终图像（确保是 PreviewImage 输出）
                var activeTabNow = activeTabName();
                if (activeTabNow === 'livepaint' && entry && entry.outputs && state.ctx) {
                    // 找 PreviewImage 节点的ID
                    var previewNodeIds = [];
                    Object.keys(state.ctx.api).forEach(function (id) {
                        if (state.ctx.api[id].class_type === 'PreviewImage') {
                            previewNodeIds.push(id);
                        }
                    });
                    // 从 history 输出中获取 PreviewImage 节点的图像
                    for (var pi = 0; pi < previewNodeIds.length; pi++) {
                        var pid = previewNodeIds[pi];
                        if (entry.outputs[pid] && entry.outputs[pid].images && entry.outputs[pid].images.length) {
                            var finalImg = entry.outputs[pid].images[0];
                            var vurl = server.replace(/[\/]+$/, '') + '/view?filename=' + encodeURIComponent(finalImg.filename) +
                                (finalImg.subfolder ? '&subfolder=' + encodeURIComponent(finalImg.subfolder) : '') +
                                '&type=' + (finalImg.type || 'output');
                            try {
                                var resp = await fetch(vurl);
                                var blob = await resp.blob();
                                var b64 = await new Promise(function (res) {
                                    var fr = new FileReader();
                                    fr.onload = function () { res(String(fr.result).split(',')[1]); };
                                    fr.readAsDataURL(blob);
                                });
                                if (b64) {
                                    results = [{ nodeId: pid, base64: b64, filename: finalImg.filename, type: 'image' }];
                                    log('✓ 已从 history 获取 PreviewImage 图像（节点 ' + pid + '）', 'ok');
                                    break;
                                }
                            } catch (e) {}
                        }
                    }
                }

                if (!results.length && state.lastPreview) {
                    // 兜底①：工作流只有预览节点（PreviewImage/Image Comparer）时，结果只进 temp/WS 预览，
                    // 用 WebSocket 捕获的实时预览 base64 作为结果
                    log('→ /history 无保存图，改用实时预览捕获结果图…', 'info');
                    results = [{ nodeId: 'ws', base64: state.lastPreview, filename: 'preview.png' }];
                }
                if (!results.length) {
                    // 兜底②：从 ComfyUI output 目录直接读取本次生成的图片（兼容 Image Saver 等子目录保存）
                    log('→ /history 未取到输出，改从 ComfyUI output 目录读取本任务图片…', 'info');
                    var outDir = state.wfDir.replace(/[\\/]+$/, '') + '/../../../output';
                    var files = window.PS.fsListImagesSince(outDir, stamp - 5000);
                    results = [];
                    files.slice(0, 2).forEach(function (fp) {
                        var b64 = window.PS.fsReadB64(fp);
                        if (b64) results.push({ nodeId: 'fs', base64: b64, filename: fp.split(/[\\/]/).pop() });
                    });
                }
                if (batchMode) {
                    var br = results[0];
                    if (!br || !br.base64) throw new Error('未取到批量结果图像');
                    if (!window.PS.fsWriteB64(batchInput.outPath, br.base64)) throw new Error('写入结果失败：' + batchInput.outPath);
                    log('✓ 已保存：' + batchInput.outPath, 'ok');
                    if (window.__stopTrack) { try { window.__stopTrack(); } catch (e) {} window.__stopTrack = null; }
                    setProgress(100);
                    return true;
                }
                if (!results.length) {
                    lastRunError = '未取到结果图像';
                    log('⚠ 仍未取到结果图像（请检查 ComfyUI 输出目录）', 'err');
                    return false;
                }
                for (var i = 0; i < results.length; i++) {
                    var r = results[i];
                    var isVideo = r.type === 'video' || /\.(webm|mp4|mov|avi|mkv|webp|gif)$/i.test(r.filename || '');
                    var ext = isVideo ? (r.filename.split('.').pop() || 'webm') : 'png';
                    var outFile = tempPath + '/ps_out_' + stamp + '_' + i + '.' + ext;
                    if (!window.PS.fsWriteB64(outFile, r.base64)) { throw new Error('写入结果文件失败'); }

                // 实时绘画标签页：显示在图像窗口中，不回写 PS
                    var activeTab = activeTabName();
                    if (activeTab === 'livepaint' && !isVideo) {
                        var canvas = $('livepaintCanvas');
                        canvas.innerHTML = '<img src="data:image/png;base64,' + r.base64 + '" style="width:100%;height:100%;object-fit:contain;" />';
                        log('✓ 图像已显示在实时绘画窗口', 'ok');
                        // 实时绘画只显示第一张结果
                        break;
                    }

                    var docName = 'comfyui_' + (i + 1);
                    var useMode = importMode;
                    if (isVideo) {
                        useMode = 'place_smart_object';
                        log('→ 写回 Photoshop（智能对象）：' + docName + '（' + r.filename + '）', 'info');
                    } else {
                        log('→ 写回 Photoshop：' + docName + '（' + importMode + '）', 'info');
                    }
                    var off = state.captureOffset || {};
                    var px = (importMode === 'paste_in_place' && off.x !== null) ? off.x : undefined;
                    var py = (importMode === 'paste_in_place' && off.y !== null) ? off.y : undefined;
                    var tw = (importMode === 'new_layer' || importMode === 'paste_in_place') ? off.w : undefined;
                    var th = (importMode === 'new_layer' || importMode === 'paste_in_place') ? off.h : undefined;
                    await psCmd('import', outFile, useMode, docName, px, py, tw, th);
                }
                if (window.__stopTrack) { try { window.__stopTrack(); } catch (e) {} window.__stopTrack = null; }
                setProgress(100);
                log('✓ 全部完成！结果已回到 Photoshop', 'ok');
                return true;
            } catch (e) {
                var errText = (e && e.message) ? e.message : (typeof e === 'string' ? e : String(e));
                var wasCancel = !!state.cancelling || /^已取消$/.test(errText);
                if (wasCancel) {
                    lastRunError = '';
                    log('→ 任务已取消', 'info');
                } else if (source === 'selected_area' && /没有这种元素|No such element|没有激活的选区|没有设置选区/i.test(errText)) {
                    lastRunError = '没有设置选区';
                    log('✗ ' + errText, 'err');
                } else {
                    lastRunError = briefFailureReason(e, '启动失败');
                    log('✗ ' + errText, 'err');
                }
                // 生成失败，强制停止实时联动
                if (liveSyncTimer) {
                    clearInterval(liveSyncTimer);
                    liveSyncTimer = null;
                    liveSyncToken++;
                    lastB64Hash = '';
                    $('btnLivePaintSync').textContent = '🔴 启动实时联动';
                    $('btnLivePaintSync').classList.remove('btn-danger');
                    log('→ 已自动停止实时联动' + (wasCancel ? '' : '（生成失败）'), 'info');
                    syncRunButtonState();
                }
            } finally {
                if (window.__stopTrack) { try { window.__stopTrack(); } catch (e) {} window.__stopTrack = null; }
                clearActiveTask();
                state.promptId = null;
                setProgress(0);
                if (lastRunError) setStatus('失败：' + lastRunError);
                else if (state.cancelling) setStatus('已取消');
                else setStatus('空闲');
            }
    }

    // 忙碌状态：运行中禁用”运行”、启用”取消”；空闲反之
    var runTimer = null;
    var runStart = 0;
    var taskBusy = false;
    var TASK_LOCK_CONTROL_SELECTOR = 'input, select, textarea, button';
    var taskLockedPanel = null;
    var taskLockPrevDisabled = null;
    var taskLockObserver = null;
    function syncRunButtonState() {
        var runBtn = $('btnRun');
        if (runBtn) runBtn.disabled = !!taskBusy || activeTabName() === 'help' || !!liveSyncTimer;
        // 实时联动进行中或刚停止待收尾时，实时联动按钮保持可点击；普通任务运行期间随面板锁定
        var liveBtn = $('btnLivePaintSync');
        if (liveBtn) {
            // 每次按当前状态确定性设置，避免在 API/本地工作流任务结束后遗留禁用状态
            liveBtn.disabled = !!taskBusy && !liveSyncTimer && !liveSyncKeepUnlocked;
        }
        refreshMergedTaskButton();
    }
    function lockActiveTabContent() {
        if (taskLockedPanel) return;
        var panel = document.getElementById('tab-' + activeTabName());
        if (!panel) return;
        var activeEl = document.activeElement;
        if (activeEl && panel.contains(activeEl) && typeof activeEl.blur === 'function') activeEl.blur();
        taskLockPrevDisabled = new Map();
        panel.querySelectorAll(TASK_LOCK_CONTROL_SELECTOR).forEach(function (el) {
            // 实时联动进行中/刚停止待收尾时允许点击实时联动按钮（停止或重新启动）
            if (el.id === 'btnLivePaintSync' && (liveSyncTimer || liveSyncKeepUnlocked)) {
                taskLockPrevDisabled.set(el, false);
                return;
            }
            taskLockPrevDisabled.set(el, !!el.disabled);
            el.disabled = true;
        });
        panel.classList.add('task-locked');
        taskLockedPanel = panel;
        // 任务期间部分状态刷新逻辑可能会重新启用按钮/控件，这里持续锁住
        if (window.MutationObserver) {
            taskLockObserver = new MutationObserver(function () {
                if (!taskLockedPanel) return;
                taskLockedPanel.querySelectorAll(TASK_LOCK_CONTROL_SELECTOR).forEach(function (el) {
                    if (el.id === 'btnLivePaintSync' && (liveSyncTimer || liveSyncKeepUnlocked)) return;
                    if (!el.disabled) el.disabled = true;
                });
            });
            taskLockObserver.observe(panel, {
                subtree: true,
                childList: true,
                attributes: true,
                attributeFilter: ['disabled']
            });
        }
    }
    function unlockActiveTabContent() {
        if (taskLockObserver) {
            taskLockObserver.disconnect();
            taskLockObserver = null;
        }
        var panel = taskLockedPanel;
        var prev = taskLockPrevDisabled;
        taskLockedPanel = null;
        taskLockPrevDisabled = null;
        if (!panel) return;
        panel.classList.remove('task-locked');
        panel.querySelectorAll(TASK_LOCK_CONTROL_SELECTOR).forEach(function (el) {
            if (prev && prev.has(el)) el.disabled = !!prev.get(el);
            else el.disabled = false;
        });
        liveSyncKeepUnlocked = false;
    }
    // 拦截标签页内非表单控件（如自定义画布、可点击标签）在任务运行期间的交互
    ['click', 'mousedown', 'pointerdown', 'touchstart', 'dblclick', 'contextmenu', 'drop', 'dragover'].forEach(function (evtName) {
        document.addEventListener(evtName, function (e) {
            if (!taskBusy || !taskLockedPanel) return;
            if (e.target && taskLockedPanel.contains(e.target)) {
                if ((liveSyncTimer || liveSyncKeepUnlocked) && e.target.closest && e.target.closest('#btnLivePaintSync')) return;
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);
    });
    function setBusy(busy) {
        taskBusy = !!busy;
        $('btnCancel').disabled = !busy;
        if (busy) lockActiveTabContent();
        else unlockActiveTabContent();
        syncRunButtonState();
        // 任务运行期间锁定当前标签页，防止切换标签页导致任务上下文错位；完成/停止/取消后解锁
        document.querySelectorAll('.tab-btn').forEach(function (tabBtn) {
            tabBtn.disabled = !!busy;
        });
        // 任务运行期间锁定工作流下拉框，防止运行中切换工作流导致上下文错位；完成/取消后解锁
        var wfSelEl = $('wfSel');
        if (wfSelEl) wfSelEl.disabled = busy;
        var liveWfSelEl = $('livepaintWfSel');
        if (liveWfSelEl) liveWfSelEl.disabled = busy;
        var anim = $('loadingAnim');
        var stat = $('loadingStatic');
        if (anim) anim.style.display = busy ? 'inline-block' : 'none';
        if (stat) stat.style.display = busy ? 'none' : 'inline-block';
        var rt = $('runTime');
        if (busy) {
            runStart = Date.now();
            if (runTimer) clearInterval(runTimer);
            runTimer = setInterval(function () {
                var elapsed = (Date.now() - runStart) / 1000;
                var h = Math.floor(elapsed / 3600);
                var m = Math.floor((elapsed % 3600) / 60);
                var s = (elapsed % 60).toFixed(1);
                var parts = [];
                if (h > 0) parts.push(h + 'h');
                if (m > 0) parts.push(m + 'm');
                parts.push(s + 's');
                if (rt) rt.textContent = '运行总时长：' + parts.join(' ');
            }, 100);
        } else {
            if (runTimer) { clearInterval(runTimer); runTimer = null; }
        }
    }

    // ---------- 取消任务 ----------
    $('btnCancel').onclick = function () {
        // 优先取消 API 请求
        if (state.apiAbortController && activeTabName() === 'api') {
            state.apiAbortController.abort();
            log('→ 已取消 API 生成请求', 'info');
            setProgress(0);
            setStatus('已取消');
            setBusy(false);
            state.apiAbortController = null;
            $('btnCancel').disabled = true;
            refreshMergedTaskButton();
            return;
        }
        // 忙碌中即可取消：提交前/上传中/批次间隙 promptId 可能为空，不应拦截
        if (state.cancelling) return;
        state.cancelling = true;
        setStatus('已取消');
        log('→ 正在取消任务…', 'info');
        var srv = getServer();
        // 有进行中的提示才中断并出队；否则仅置位取消标志，批次循环在下一张前停止
        if (state.promptId) {
            window.ComfyUI.interrupt(srv).catch(function () {});
            window.ComfyUI.deleteQueue(srv, state.promptId).catch(function () {});
        }
        $('btnCancel').disabled = true;
        refreshMergedTaskButton();
    };

    // ---------- 面板关闭/重启后恢复正在运行的 ComfyUI 任务 ----------
    var ACTIVE_TASK_KEY = 'comfyui-active-task-v1';
    var restoredTaskWatcher = null;

    function saveActiveTask(meta) {
        try {
            localStorage.setItem(ACTIVE_TASK_KEY, JSON.stringify(meta));
            if (window.__prefsFlush) window.__prefsFlush([ACTIVE_TASK_KEY]);
        } catch (e) {}
    }
    function loadActiveTask() {
        try {
            var raw = localStorage.getItem(ACTIVE_TASK_KEY);
            if (!raw) return null;
            var m = JSON.parse(raw);
            return (m && m.promptId) ? m : null;
        } catch (e) { return null; }
    }
    function clearActiveTask() {
        try { localStorage.removeItem(ACTIVE_TASK_KEY); } catch (e) {}
    }
    function normalizeServerBase(server) {
        return String(server || '').replace(/\/+$/, '');
    }
    function fetchComfyQueue(server) {
        return fetch(normalizeServerBase(server) + '/queue')
            .then(function (r) { return r.ok ? r.json() : Promise.reject('HTTP ' + r.status); });
    }
    function queueStateOfPrompt(queue, promptId) {
        var lists = [queue && queue.queue_running, queue && queue.queue_pending];
        for (var i = 0; i < lists.length; i++) {
            var list = lists[i] || [];
            for (var j = 0; j < list.length; j++) {
                var item = list[j];
                if (!item) continue;
                if (Array.isArray(item) && item[1] === promptId) return i === 0 ? 'running' : 'pending';
                if (!Array.isArray(item) && (item.prompt_id === promptId || item.promptId === promptId)) return i === 0 ? 'running' : 'pending';
            }
        }
        return '';
    }
    function fetchComfyHistoryEntry(server, promptId) {
        return fetch(normalizeServerBase(server) + '/history/' + encodeURIComponent(promptId))
            .then(function (r) { return r.ok ? r.json() : {}; })
            .then(function (h) { return (h && h[promptId]) || null; });
    }
    function historyOutcome(entry) {
        var st = (entry && entry.status) || {};
        if (st.completed || st.status_str === 'success') return 'success';
        if (st.status_str === 'error' || st.completed === false) return 'error';
        return 'pending';
    }
    function stopRestoredTaskWatcher() {
        var w = restoredTaskWatcher;
        restoredTaskWatcher = null;
        if (!w) return;
        w.finished = true;
        if (w.timer) { clearInterval(w.timer); w.timer = null; }
        if (w.stopTrack) { try { w.stopTrack(); } catch (e) {} w.stopTrack = null; }
    }

    // 恢复任务完成后的结果处理：从 /history 取结果并写回 Photoshop（与 runCore 的收尾流程一致）
    async function applyRestoredTaskResult(meta, entry) {
        var server = normalizeServerBase(meta.server || getServer());
        var results = await window.ComfyUI.collectResults(server, entry, meta.saveNodes || []);
        if (!results.length && meta.wfDir) {
            log('→ /history 未取到输出，改从 ComfyUI output 目录读取本任务图片…', 'info');
            var outDir = String(meta.wfDir).replace(/[\\/]+$/, '') + '/../../../output';
            var files = window.PS.fsListImagesSince(outDir, (meta.startedAt || Date.now()) - 5000);
            (files || []).slice(0, 2).forEach(function (fp) {
                var b64 = window.PS.fsReadB64(fp);
                if (b64) results.push({ nodeId: 'fs', base64: b64, filename: fp.split(/[\\/]/).pop() });
            });
        }
        if (meta.batchMode && meta.batchOutPath) {
            var br = results[0];
            if (!br || !br.base64) throw new Error('未取到批量结果图像');
            if (!window.PS.fsWriteB64(meta.batchOutPath, br.base64)) throw new Error('写入结果失败：' + meta.batchOutPath);
            log('✓ 已保存：' + meta.batchOutPath, 'ok');
            return true;
        }
        if (!results.length) throw new Error('未取到结果图像');
        var tempPath = await psCmd('temp');
        if (!tempPath) throw new Error('取不到 PS 临时目录');
        var stamp = meta.stamp || Date.now();
        var importMode = meta.importMode || 'new_layer';
        var off = meta.captureOffset || { x: null, y: null, w: null, h: null };
        for (var i = 0; i < results.length; i++) {
            var r = results[i];
            var isVideo = r.type === 'video' || /\.(webm|mp4|mov|avi|mkv|webp|gif)$/i.test(r.filename || '');
            var ext = isVideo ? (r.filename.split('.').pop() || 'webm') : 'png';
            var outFile = tempPath + '/ps_out_' + stamp + '_' + i + '.' + ext;
            if (!window.PS.fsWriteB64(outFile, r.base64)) throw new Error('写入结果文件失败');
            if (meta.tab === 'livepaint' && !isVideo) {
                var canvas = $('livepaintCanvas');
                if (canvas) canvas.innerHTML = '<img src="data:image/png;base64,' + r.base64 + '" style="width:100%;height:100%;object-fit:contain;" />';
                log('✓ 图像已显示在实时绘画窗口', 'ok');
                break;
            }
            var docName = 'comfyui_' + (i + 1);
            var useMode = isVideo ? 'place_smart_object' : importMode;
            if (isVideo) {
                log('→ 写回 Photoshop（智能对象）：' + docName + '（' + r.filename + '）', 'info');
            } else {
                log('→ 写回 Photoshop：' + docName + '（' + importMode + '）', 'info');
            }
            var px = (importMode === 'paste_in_place' && off.x !== null) ? off.x : undefined;
            var py = (importMode === 'paste_in_place' && off.y !== null) ? off.y : undefined;
            var tw = (importMode === 'new_layer' || importMode === 'paste_in_place') ? off.w : undefined;
            var th = (importMode === 'new_layer' || importMode === 'paste_in_place') ? off.h : undefined;
            await psCmd('import', outFile, useMode, docName, px, py, tw, th);
        }
        return true;
    }

    async function finishRestoredTask(meta, outcome, entry) {
        stopRestoredTaskWatcher();
        if (outcome === 'cancelled') {
            clearActiveTask();
            state.promptId = null;
            state.cancelling = false;
            setProgress(0);
            setStatus('已取消');
            log('→ 任务已取消', 'info');
            setBusy(false);
            return;
        }
        if (outcome === 'error') {
            clearActiveTask();
            state.promptId = null;
            setProgress(0);
            setStatus('失败：ComfyUI 执行出错');
            log('✗ 上次任务在 ComfyUI 中执行失败', 'err');
            setBusy(false);
            return;
        }
        if (outcome === 'lost') {
            clearActiveTask();
            state.promptId = null;
            setProgress(0);
            setStatus('空闲');
            log('→ 上次任务已不在 ComfyUI 队列中（可能服务已重启）', 'warn');
            setBusy(false);
            return;
        }
        // success：恢复结果并写回 PS
        setProgress(96);
        setStatus('恢复任务结果…');
        log('✓ 生成完成（已恢复上次任务）', 'ok');
        try {
            await applyRestoredTaskResult(meta, entry);
            clearActiveTask();
            state.promptId = null;
            setProgress(100);
            setStatus('完成');
            log('✓ 全部完成！结果已回到 Photoshop', 'ok');
        } catch (e) {
            clearActiveTask();
            state.promptId = null;
            setProgress(0);
            var msg = (e && e.message) ? e.message : (typeof e === 'string' ? e : String(e));
            setStatus('失败：' + msg);
            log('✗ 恢复任务结果失败：' + msg, 'err');
        } finally {
            setProgress(0);
            setBusy(false);
        }
    }

    async function pollRestoredTask(w, server) {
        if (!w || w.finished || w.polling || restoredTaskWatcher !== w) return;
        w.polling = true;
        try {
            if (state.promptId !== w.promptId) {
                stopRestoredTaskWatcher();
                return;
            }
            var qOk = false, qState = '', hOk = false, entry = null;
            try {
                var q = await fetchComfyQueue(server);
                qOk = true;
                qState = queueStateOfPrompt(q, w.promptId);
            } catch (e) {}
            try {
                entry = await fetchComfyHistoryEntry(server, w.promptId);
                hOk = true;
            } catch (e) {}
            if (w.finished || restoredTaskWatcher !== w) return;

            if (state.cancelling) {
                if (!qState || entry) {
                    w.finished = true;
                    await finishRestoredTask(w.meta, 'cancelled', entry);
                }
                return;
            }
            if (entry) {
                var outcome = historyOutcome(entry);
                w.finished = true;
                await finishRestoredTask(w.meta, outcome === 'success' ? 'success' : 'error', entry);
                return;
            }
            if (qOk && !qState && hOk) {
                w.missCount++;
                if (w.missCount >= 3) {
                    w.finished = true;
                    await finishRestoredTask(w.meta, 'lost', null);
                    return;
                }
            } else {
                w.missCount = 0;
            }
            if (!w.lastEventAt || Date.now() - w.lastEventAt > 2500) {
                var elapsed = Math.max(0, (Date.now() - (w.meta.startedAt || Date.now())) / 1000);
                var pct = Math.min(90, 10 + (elapsed / 60) * 80);
                if (pct > w.progress) { w.progress = pct; setProgress(pct); }
                setStatus((qState === 'pending' ? '排队中… 已等待 ' : '生成中… 已等待 ') + Math.round(elapsed) + 's');
            }
        } finally {
            w.polling = false;
        }
    }

    function startRestoredTaskWatcher(meta, server, queueState) {
        stopRestoredTaskWatcher();
        var promptId = meta.promptId;
        state.promptId = promptId;
        state.cancelling = false;
        setBusy(true);
        if (meta.startedAt) runStart = meta.startedAt;
        var elapsed = Math.max(0, (Date.now() - (meta.startedAt || Date.now())) / 1000);
        var initialPct = Math.min(90, 10 + (elapsed / 60) * 80);
        setProgress(initialPct);
        setStatus(queueState === 'pending' ? '已恢复任务状态：排队中…' : '已恢复运行状态：生成中…');
        log('✓ 已恢复上次任务状态（任务号 ' + String(promptId).slice(0, 8) + '，' +
            (queueState === 'pending' ? '队列等待中' : '正在执行') + '）', 'ok');

        var w = {
            promptId: promptId, meta: meta, server: server, timer: null, stopTrack: null,
            finished: false, polling: false, progress: initialPct, lastEventAt: 0, missCount: 0
        };
        restoredTaskWatcher = w;

        // 必须复用原任务的 clientId：ComfyUI 只把 executing/progress/progress_state 等事件发给提交任务时的 client_id
        var restoreClientId = meta.clientId || ('ps-panel-' + (meta.stamp || Date.now()));
        var totalNodesForProgress = Number(meta.totalNodes) || 0;
        window.ComfyUI.trackProgress(server, restoreClientId, function (msg) {
            if (!msg || !msg.type || w.finished || restoredTaskWatcher !== w) return;
            if (msg.type === 'preview_image') return;
            var d = msg.data || {};
            if (d.prompt_id && d.prompt_id !== promptId) return;
            w.lastEventAt = Date.now();
            if (msg.type === 'progress_state' && d.nodes) {
                // progress_state 包含当前任务已开始节点的状态，可还原节点级实时进度
                var finished = 0;
                var running = null;
                Object.keys(d.nodes).forEach(function (nid) {
                    var ns = d.nodes[nid] || {};
                    if (ns.state === 'finished') finished++;
                    else if (ns.state === 'running') running = ns;
                });
                var totalN = totalNodesForProgress || Object.keys(d.nodes).length || 1;
                var units = finished;
                if (running) {
                    var rv = Number(running.value) || 0;
                    var rm = Number(running.max) || 1;
                    units += rm > 0 ? Math.max(0, Math.min(1, rv / rm)) : 0;
                }
                var pct = Math.min(92, Math.max(10, (units / totalN) * 85));
                if (pct > w.progress) { w.progress = pct; setProgress(pct); }
                if (running) {
                    var rv2 = Number(running.value) || 0;
                    var rm2 = Number(running.max) || 1;
                    if (rm2 > 1) {
                        setStatus('采样中 ' + Math.round(rv2) + ' / ' + Math.round(rm2));
                    } else {
                        var rnid = String(running.node_id || running.real_node_id || '');
                        var rinfo = (state.ctx && state.ctx.api && state.ctx.api[rnid]) || null;
                        setStatus('执行中：' + (rinfo ? rinfo.class_type : rnid));
                    }
                }
            } else if (msg.type === 'progress' && d.max) {
                var pct2 = Math.min(92, 12 + (d.value / d.max) * 80);
                if (pct2 > w.progress) { w.progress = pct2; setProgress(pct2); }
                setStatus('采样中 ' + d.value + ' / ' + d.max);
            } else if (msg.type === 'executing') {
                if (d.node === 0) {
                    setProgress(95);
                    setStatus('收尾…');
                } else if (d.node) {
                    if (w.progress < 15) { w.progress = 15; setProgress(15); }
                    var nodeId = String(d.node);
                    var info = (state.ctx && state.ctx.api && state.ctx.api[nodeId]) || null;
                    setStatus('执行中：' + (info ? info.class_type : nodeId));
                }
            } else if (msg.type === 'execution_success') {
                w.progress = 98;
                setProgress(98);
                setStatus('完成中…');
            } else if (msg.type === 'execution_error') {
                setStatus('失败：ComfyUI 执行出错');
            }
        }).then(function (trackObj) {
            if (!trackObj) return;
            if (!restoredTaskWatcher || restoredTaskWatcher !== w || w.finished) {
                try { trackObj.stop(); } catch (e) {}
                return;
            }
            w.stopTrack = trackObj.stop;
        }).catch(function () {});

        w.timer = setInterval(function () { pollRestoredTask(w, server); }, 900);
        pollRestoredTask(w, server);
    }

    var restoringActiveTask = false;
    async function restoreActiveTask() {
        if (restoringActiveTask || restoredTaskWatcher || taskBusy || state.promptId) return;
        var meta = loadActiveTask();
        if (!meta) return;
        restoringActiveTask = true;
        try {
            var server = meta.server || getServer();
            try {
                server = await window.ComfyUI.resolve(server);
            } catch (e) {
                // ComfyUI 暂时离线：保留记录，等下次检测到在线后再恢复
                return;
            }
            if (restoredTaskWatcher || taskBusy || state.promptId) return;
            var inQueue = '';
            try {
                var q = await fetchComfyQueue(server);
                inQueue = queueStateOfPrompt(q, meta.promptId);
            } catch (e) {}
            var entry = null;
            try { entry = await fetchComfyHistoryEntry(server, meta.promptId); } catch (e) {}
            if (restoredTaskWatcher || taskBusy || state.promptId) return;

            if (inQueue) {
                startRestoredTaskWatcher(meta, server, inQueue);
                return;
            }
            if (entry) {
                var outcome = historyOutcome(entry);
                if (outcome === 'success') {
                    state.promptId = meta.promptId;
                    state.cancelling = false;
                    setBusy(true);
                    if (meta.startedAt) runStart = meta.startedAt;
                    setProgress(96);
                    setStatus('恢复任务结果…');
                    log('→ 检测到上次任务已完成，正在恢复结果…', 'info');
                    await finishRestoredTask(meta, 'success', entry);
                } else if (outcome === 'error') {
                    clearActiveTask();
                    state.promptId = null;
                    setProgress(0);
                    setStatus('失败：ComfyUI 执行出错');
                    log('✗ 上次任务在 ComfyUI 中执行失败', 'err');
                } else {
                    clearActiveTask();
                }
                return;
            }
            clearActiveTask();
            log('→ 未在 ComfyUI 中找到上次运行的任务（可能已结束或服务已重启）', 'info');
        } finally {
            restoringActiveTask = false;
        }
    }

    // 刷新工作流列表
    $('btnRefresh').onclick = function () {
        state.wfName = null;
        state.ctx = null;
        loadWorkflowList();
        log('→ 已重新扫描 ComfyUI 内置工作流目录', 'info');
    };

    // ---------- 释放显存 ----------
    $('btnFreeMemory').onclick = function () {
        log('→ 正在释放显存和内存…', 'info');
        // 地址自动检索：目录对、端口变了也能找到服务
        autoDetectServer()
            .then(function (srv) { return window.ComfyUI.freeMemory(srv); })
            .then(function (ok) {
                if (ok) {
                    log('✓ 已释放显存和内存', 'ok');
                } else {
                    log('✗ 释放失败', 'err');
                }
            })
            .catch(function (e) {
                log('✗ 释放失败: ' + (e.message || e), 'err');
            });
    };

    // 启动：恢复上次配置 -> 重扫工作流 -> 应用下拉类设置 -> 就绪
    bindAutosave();
    restoreSettings();
    // 等比锁定默认开启：按当前已回填的宽高记录基准比值并应用按钮高亮
    ['workflow', 'livepaint', 'batch'].forEach(function (t) {
        var s = readRatioWH(t);
        if (s.w > 0 && s.h > 0) ratioVal[t] = s.w / s.h;
        applyRatioLockUI(t);
    });
    checkComfyStatus();
    loadWorkflowList();

    // ---------- 头像和名称编辑（写入磁盘持久化，重启/清理缓存后仍保留） ----------
    (function () {
        var PROFILE_NAME = 'profile.json';
        var AVATAR_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'mp4', 'webm', 'mov', 'avi', 'mkv'];

        function profDir() {
            var d = '';
            try { d = String(window.PS.dataDir() || ''); } catch (e) {}
            return d.replace(/[\/\\]+$/, '');
        }
        function profPath() {
            var d = profDir();
            return d ? d + '/' + PROFILE_NAME : '';
        }
        // profile.json 原子写入：先写 .tmp 再替换，避免写一半导致 JSON 损坏
        function writeProfileAtomic(p) {
            var path = profPath();
            if (!path) return false;
            var txt = JSON.stringify(p || {}, null, 2);
            try {
                var fs = require('fs');
                var tmp = path + '.tmp';
                fs.writeFileSync(tmp, txt, 'utf8');
                try { fs.renameSync(tmp, path); }
                catch (eRename) {
                    try { fs.unlinkSync(path); } catch (eUnlink) {}
                    fs.renameSync(tmp, path);
                }
                return true;
            } catch (eNode) {
                try { return !!window.PS.fsWriteText(path, txt); } catch (ePs) { return false; }
            }
        }
        // 读取磁盘上的 profile.json，返回状态：missing / corrupt / ok
        function readProfileFromDisk() {
            var path = profPath();
            if (!path) return { exists: false, ok: false, data: null };
            var text = '';
            try { text = window.PS.fsReadText(path); } catch (e) {}
            if (text === null || text === undefined || String(text).trim() === '') {
                return { exists: false, ok: false, data: null };
            }
            try {
                var o = JSON.parse(String(text));
                if (o && typeof o === 'object' && !Array.isArray(o)) return { exists: true, ok: true, data: o };
            } catch (e2) {}
            return { exists: true, ok: false, data: null };
        }
        // 从 localStorage / prefs.json 备份字段中提取头像、标题、图像背景信息
        function collectProfileFromSettings() {
            var s = {};
            try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) {}
            var p = {};
            if (!s || typeof s !== 'object') return p;
            if (s.panelTitle !== undefined) p.panelTitle = s.panelTitle;
            if (s.avatarFile) {
                p.avatarFile = s.avatarFile;
                p.avatarIsVideo = !!s.avatarIsVideo;
            }
            if (s.themeBgFile) {
                p.themeBgFile = s.themeBgFile;
                p.themeBgMime = s.themeBgMime || '';
                p.themeBgName = s.themeBgName || '';
            }
            return p;
        }
        // 把 profile 字段同步一份到 SETTINGS_KEY 并立即写入 prefs.json，供损坏时重建
        function syncProfileToSettings(p) {
            try {
                var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                if (p && typeof p === 'object') {
                    if (Object.prototype.hasOwnProperty.call(p, 'panelTitle')) s.panelTitle = p.panelTitle;
                    if (Object.prototype.hasOwnProperty.call(p, 'avatarFile')) {
                        s.avatarFile = p.avatarFile;
                        s.avatarIsVideo = !!p.avatarIsVideo;
                    }
                    if (Object.prototype.hasOwnProperty.call(p, 'themeBgFile')) {
                        s.themeBgFile = p.themeBgFile;
                        s.themeBgMime = p.themeBgMime || '';
                        s.themeBgName = p.themeBgName || '';
                    }
                }
                delete s.avatarSrc;   // 不再把头像 base64 塞进 localStorage（会超限失效且易被清理）
                localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
                if (window.__prefsFlush) window.__prefsFlush([SETTINGS_KEY]);
            } catch (e) {}
        }
        // 读取 profile：文件损坏或缺失时自动从 prefs.json 字段重建；有效但缺少个别字段时补齐
        function readProfile() {
            var raw = readProfileFromDisk();
            var fromSettings = collectProfileFromSettings();
            if (raw.ok) {
                var p = raw.data;
                var filled = false;
                Object.keys(fromSettings).forEach(function (k) {
                    if (!Object.prototype.hasOwnProperty.call(p, k)) {
                        p[k] = fromSettings[k];
                        filled = true;
                    }
                });
                if (filled) writeProfileAtomic(p);
                return p;
            }
            if (Object.keys(fromSettings).length) {
                writeProfileAtomic(fromSettings);
                log(raw.exists ? '⚠ profile.json 已损坏，已从 prefs.json 自动重建' : '→ profile.json 缺失，已从 prefs.json 自动重建', raw.exists ? 'warn' : 'info');
                return fromSettings;
            }
            return {};
        }
        // 合并写入磁盘（原子写入），并同步一份到 localStorage / prefs.json 作为兜底
        function writeProfile(patch) {
            var raw = readProfileFromDisk();
            var p = raw.ok ? raw.data : collectProfileFromSettings();
            Object.keys(patch).forEach(function (k) { p[k] = patch[k]; });
            var ok = writeProfileAtomic(p);
            syncProfileToSettings(p);
            return ok;
        }
        function mimeOf(ext, isVideo) {
            if (isVideo) return (ext === 'webm') ? 'video/webm' : 'video/mp4';
            if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
            if (ext === 'svg') return 'image/svg+xml';
            return 'image/' + (ext || 'png');
        }
        function applyAvatar(src, isVideo) {
            if (isVideo) {
                $('avatarVideo').src = src;
                $('avatarVideo').style.display = '';
                $('avatarImg').style.display = 'none';
            } else {
                $('avatarImg').src = src;
                $('avatarImg').style.display = '';
                $('avatarVideo').style.display = 'none';
            }
        }
        // 把选中的头像复制进持久化目录，并清掉其它扩展名的旧头像
        function storeAvatarFile(file, ext, isVideo) {
            var b64 = window.PS.fsReadB64(file);
            if (!b64) return null;
            var src = 'data:' + mimeOf(ext, isVideo) + ';base64,' + b64;
            var d = profDir();
            var saved = false;
            if (d) {
                AVATAR_EXTS.forEach(function (e) { if (e !== ext) window.PS.fsRemove(d + '/avatar.' + e); });
                if (window.PS.fsWriteB64(d + '/avatar.' + ext, b64)) {
                    writeProfile({ avatarFile: 'avatar.' + ext, avatarIsVideo: !!isVideo });
                    saved = true;
                }
            }
            if (!saved) {
                // 磁盘不可写时退回 localStorage，至少有本次可用（老行为）
                try {
                    var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                    s.avatarSrc = src;
                    s.avatarIsVideo = !!isVideo;
                    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
                } catch (e) {}
                log('⚠ 头像无法写入磁盘（' + (d || '无数据目录') + '），暂存内存，重启后可能丢失', 'warn');
            }
            return src;
        }
        // 旧版把头像以 base64 存在 localStorage：迁移到磁盘后再继续用
        function migrateLegacyAvatar() {
            var s = null;
            try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) {}
            if (!s || !s.avatarSrc) return null;
            var src = String(s.avatarSrc);
            var m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([\s\S]*)$/i.exec(src);
            if (m) {
                var mime = m[1].toLowerCase();
                var ext = 'png', isVideo = !!s.avatarIsVideo;
                if (mime.indexOf('video/') === 0) {
                    ext = (mime === 'video/webm') ? 'webm' : 'mp4';
                    isVideo = true;
                } else {
                    ext = (mime === 'image/jpeg') ? 'jpg' : mime.split('/')[1].replace(/[^a-z0-9]/g, '');
                }
                var d = profDir();
                if (d) {
                    AVATAR_EXTS.forEach(function (e) { if (e !== ext) window.PS.fsRemove(d + '/avatar.' + e); });
                    var rel = 'avatar.' + ext;
                    if (window.PS.fsWriteB64(d + '/' + rel, m[2])) {
                        writeProfile({ avatarFile: rel, avatarIsVideo: isVideo });
                    }
                }
                return src;   // 即使磁盘暂时不可写，这次也先显示出来
            }
            // 也可能是旧版存的纯文件路径
            var p = src.replace(/^file:\/\//i, '');
            var fe = (p.split('.').pop() || 'png').toLowerCase();
            return storeAvatarFile(p, fe, /mp4|webm|mov|avi|mkv/i.test(fe));
        }

        // 启动时恢复：磁盘 profile.json 优先，没有头像则迁移旧 localStorage
        var prof = readProfile();
        if (Object.keys(prof).length) syncProfileToSettings(prof);
        if (prof.panelTitle) $('panelTitle').textContent = prof.panelTitle;
        function applyAvatarFileByName(fname) {
            if (!fname) return false;
            var b64Saved = window.PS.fsReadB64(profDir() + '/' + fname);
            if (!b64Saved) return false;
            var extSaved = (fname.split('.').pop() || 'png').toLowerCase();
            var isVid = /mp4|webm|mov|avi|mkv/i.test(extSaved) || (fname === prof.avatarFile && !!prof.avatarIsVideo);
            applyAvatar('data:' + mimeOf(extSaved, isVid) + ';base64,' + b64Saved, isVid);
            return true;
        }
        var restored = false;
        if (prof.avatarFile && applyAvatarFileByName(prof.avatarFile)) restored = true;
        // 头像文件缺失兜底：扫描数据目录中其它 avatar.* 文件并修复 profile.json
        if (!restored) {
            var dFallback = profDir();
            var foundAvatar = '';
            if (dFallback && window.PS.fsAvailable && window.PS.fsAvailable()) {
                for (var ai = 0; ai < AVATAR_EXTS.length; ai++) {
                    var cand = 'avatar.' + AVATAR_EXTS[ai];
                    if (cand === prof.avatarFile) continue;
                    if (window.PS.fsReadB64(dFallback + '/' + cand)) { foundAvatar = cand; break; }
                }
            }
            if (foundAvatar && applyAvatarFileByName(foundAvatar)) {
                var feFound = foundAvatar.split('.').pop().toLowerCase();
                writeProfile({ avatarFile: foundAvatar, avatarIsVideo: /mp4|webm|mov|avi|mkv/i.test(feFound) });
                log('→ 头像文件缺失，已自动找回：' + foundAvatar, 'info');
                restored = true;
            }
        }
        if (!restored) {
            var legacy = migrateLegacyAvatar();
            if (legacy) applyAvatar(legacy, /^data:video\//i.test(legacy));
            if (legacy) log('→ 旧版头像已迁移到磁盘（' + profDir() + '）', 'info');
        }

        // 编辑名称
        document.querySelector('.edit-title-icon').onclick = function () {
            var current = $('panelTitle').textContent;
            var newName = window.prompt('输入插件名称（最多22个字符）', current);
            if (newName === null) return;
            newName = newName.trim().substring(0, 22);
            $('panelTitle').textContent = newName;
            writeProfile({ panelTitle: newName });
            log('→ 插件名称已更新并保存到磁盘: ' + newName, 'info');
        };

        // 修改头像
        document.querySelector('.edit-avatar-icon').onclick = async function () {
            try {
                var file = await psCmd('pick_avatar');
                if (!file) return;
                var ext = (file.split('.').pop() || 'png').toLowerCase();
                var isVideo = /mp4|webm|mov|avi|mkv/i.test(ext);
                var src = storeAvatarFile(file, ext, isVideo);
                if (src) {
                    applyAvatar(src, isVideo);
                    log('→ 头像已更新（' + (isVideo ? '视频' : '图片') + '），已保存到磁盘: ' + profDir(), 'info');
                } else {
                    log('✗ 头像保存失败：无法写入 ' + profDir(), 'err');
                }
            } catch (e) { log('选择头像失败: ' + (e && e.message ? e.message : e), 'err'); }
        };
        // 供主题图像背景等复用 profile.json 与数据目录
        window.__profileStore = { dir: profDir, read: readProfile, write: writeProfile };
    })();

    // 标签页切换
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
        btn.onclick = function () {
            if (taskBusy) return;   // 任务运行期间禁止切换标签页
            var tab = this.dataset.tab;
            state.uiTab = tab;   // 记录当前标签页，运行/缩放/加载都以此为准
            document.querySelectorAll('.tab-btn').forEach(function (b) { b.classList.remove('active'); });
            this.classList.add('active');
            document.getElementById('tab-workflow').style.display = (tab === 'workflow') ? '' : 'none';
            document.getElementById('tab-livepaint').style.display = (tab === 'livepaint') ? '' : 'none';
            document.getElementById('tab-api').style.display = (tab === 'api') ? '' : 'none';
            document.getElementById('tab-help').style.display = (tab === 'help') ? '' : 'none';
            var tabName = { workflow: '本地工作流', livepaint: '实时绘画', api: 'API接口', help: '使用说明' };
            log('→ 切换到「' + (tabName[tab] || tab) + '」标签页', 'info');

            // 切换标签页时停止实时联动（避免冲突）
            if (tab !== 'livepaint' && liveSyncTimer) {
                clearInterval(liveSyncTimer);
                liveSyncTimer = null;
                liveSyncToken++;
                lastB64Hash = '';
                $('btnLivePaintSync').textContent = '🔴 启动实时联动';
                $('btnLivePaintSync').classList.remove('btn-danger');
                log('→ 已停止实时联动（切换标签页）', 'info');
            }
            // 使用说明标签页、任务运行中、实时联动进行中均禁用「启动任务」（含合并启停键）
            syncRunButtonState();

            // 切换到实时绘画时，保存本地工作流配置并隔离
            if (tab === 'livepaint') {
                // 保存本地工作流配置（提示词不参与隔离：各标签页运行时按当前标签页取值，互不影响）
                state.savedLocalConfig = {
                    source: $('source').value,
                    refImages: state.refImages ? state.refImages.slice() : [],
                    refVideos: state.refVideos ? state.refVideos.slice() : [],
                    batch: { enabled: state.batch.enabled, files: state.batch.files.slice() }
                };
                // 设置实时绘画自己的配置（强制从活动图层取图，不使用参考图/视频）
                $('source').value = 'active_layer';
                state.refImages = [];
                state.refVideos = [];
                state.batch.enabled = false;
                applyBatchUI();
                // 实时绘画默认取消随机种子
                if ($('randomSeed')) $('randomSeed').checked = false;
                // 实时绘画提示词：首次进入填工作流默认值，之后切换标签页保留已输入内容
            }

            // 切回本地工作流时，恢复之前保存的配置（提示词框全程不清理、不重写）
            if (tab === 'workflow' && state.savedLocalConfig) {
                $('source').value = state.savedLocalConfig.source;
                state.refImages = state.savedLocalConfig.refImages.slice();
                state.refVideos = state.savedLocalConfig.refVideos.slice();
                var savedBatch = state.savedLocalConfig.batch || null;
                // 切换到其他标签页时自动勾选随机种子
                if ($('randomSeed')) $('randomSeed').checked = true;
                state.savedLocalConfig = null;
            }

            // 切换回本地工作流时，重新加载之前选择的工作流（避免被实时绘画覆盖）
            if (tab === 'workflow' && $('wfSel').value) {
                state.suppressPromptReset = true;
                try {
                    selectWorkflow($('wfSel').value, 'workflow');
                } finally {
                    state.suppressPromptReset = false;
                }
                if (savedBatch) {
                    state.batch.enabled = savedBatch.enabled;
                    state.batch.files = savedBatch.files.slice();
                    applyBatchUI();
                }
            }

            // 切换到实时绘画时自动加载工作流
            if (tab === 'livepaint') {
                // 填充实时绘画工作流下拉框
                var sel = $('livepaintWfSel');
                sel.innerHTML = '';
                try {
                    var files = window.PS.fsListWorkflows(state.wfDir);
                    if (!files) files = [];
                    var liveWfs = files.filter(function (f) {
                        return f.indexOf('实时') >= 0 || f.indexOf('live') >= 0 || f.indexOf('绘画') >= 0;
                    });
                    if (liveWfs.length === 0) liveWfs = ['实时绘画.json'];
                    liveWfs.forEach(function (f) {
                        var opt = document.createElement('option');
                        opt.value = f;
                        opt.textContent = f.replace('.json', '');
                        sel.appendChild(opt);
                    });
                    // 默认选择第一个，或从 localStorage 恢复上次选择
                    if (sel.options.length > 0) {
                        var savedWf = localStorage.getItem('comfyui-livepaint-wf') || '';
                        var found = false;
                        for (var i = 0; i < sel.options.length; i++) {
                            if (sel.options[i].value === savedWf) {
                                sel.value = savedWf;
                                found = true;
                                break;
                            }
                        }
                        if (!found) {
                            sel.value = sel.options[0].value;
                        }
                        selectWorkflow(sel.value, 'livepaint');
                        // 同步实时绘画提示词（首次进入填默认值，之后保留/恢复）
                        if (state.ctx) syncLivePrompt(state.ctx, window.Graph2API.primarySave(state.ctx), sel.value);
                        // 诊断用：明确实时绘画这套工作流的图像缩放节点
                        var liveResizeId = state.imgResizeNodeByTab && state.imgResizeNodeByTab.livepaint;
                        if (liveResizeId) log('→ 实时绘画图像缩放节点：' + liveResizeId, 'info');
                        else log('⚠ 当前实时绘画工作流没有直接接在预览/保存节点上的 ImageResize+ 节点，图像缩放不显示', 'warn');
                    }
                } catch (e) {
                    log('✗ 加载实时绘画工作流列表失败: ' + (e.message || e), 'err');
                }
            }
        };
    });

    // 设置面板：标题悬停自动弹出独立侧边栏
    var settingsSidebarTimer = null;
    function clearSettingsSidebarTimer() {
        if (settingsSidebarTimer) { clearTimeout(settingsSidebarTimer); settingsSidebarTimer = null; }
    }
    function closeSettingsSidebars(except) {
        document.querySelectorAll('#settingsDropdown .settings-group.open').forEach(function (group) {
            if (group !== except) group.classList.remove('open');
        });
    }
    function positionSettingsSidebar(group) {
        var body = group.querySelector('.settings-group-body');
        if (!body) return;
        body.style.top = '0px';
        var rect = body.getBoundingClientRect();
        var groupRect = group.getBoundingClientRect();
        var shift = 0;
        var maxBottom = window.innerHeight - 8;
        if (rect.bottom > maxBottom) shift = maxBottom - rect.bottom;
        if (groupRect.top + shift < 8) shift = 8 - groupRect.top;
        body.style.top = shift + 'px';
    }
    function openSettingsSidebar(group) {
        clearSettingsSidebarTimer();
        closeSettingsSidebars(group);
        group.classList.add('open');
        positionSettingsSidebar(group);
    }
    (function initSettingsSidebars() {
        var groups = document.querySelectorAll('#settingsDropdown .settings-group');
        groups.forEach(function (group) {
            var title = group.querySelector('.settings-group-title');
            if (!title) return;
            title.addEventListener('mouseenter', function () { openSettingsSidebar(group); });
            group.addEventListener('mouseenter', clearSettingsSidebarTimer);
            group.addEventListener('mouseleave', function () {
                clearSettingsSidebarTimer();
                settingsSidebarTimer = setTimeout(function () {
                    group.classList.remove('open');
                    settingsSidebarTimer = null;
                }, 180);
            });
            title.addEventListener('click', function (e) {
                e.stopPropagation();
                openSettingsSidebar(group);
            });
        });
    })();

    // 进度条样式：默认进度条 / 极简进度条 / 火焰进度条 / 电弧进度条
    (function initProgressStyle() {
        var saved = 'default';
        try { saved = localStorage.getItem(PROGRESS_STYLE_KEY) || 'default'; } catch (e) {}
        applyProgressStyle(saved);
        document.querySelectorAll('input[name="progressStyle"]').forEach(function (radio) {
            radio.onchange = function () {
                var val = (this.value === 'flame' || this.value === 'lightning' || this.value === 'minimal') ? this.value : 'default';
                if (progressStyleCurrent === val) return;
                applyProgressStyle(val);
                try { localStorage.setItem(PROGRESS_STYLE_KEY, val); } catch (e) {}
                if (window.__prefsFlush) window.__prefsFlush([PROGRESS_STYLE_KEY]);
            };
        });
        // 极简进度条 / 火焰进度条 / 电弧进度条颜色设置
        applyProgressMinimalColor(progressMinimalColor, false);
        applyProgressFlameColor(progressFlameColor, false);
        applyProgressLightningColor(progressLightningColor, false);
        var minimalInp = $('minimalColorInput'), minimalHex = $('minimalColorHex');
        if (minimalInp) {
            minimalInp.oninput = function () { applyProgressMinimalColor(this.value, true); };
            minimalInp.onchange = function () { applyProgressMinimalColor(this.value, true); };
        }
        bindHexColorInput(minimalHex, minimalInp, function () {
            if (minimalInp) applyProgressMinimalColor(minimalInp.value, true, true);
        });
        var flameInp = $('flameColorInput'), flameHex = $('flameColorHex');
        var lightningInp = $('lightningColorInput'), lightningHex = $('lightningColorHex');
        if (flameInp) {
            flameInp.oninput = function () { applyProgressFlameColor(this.value, true); };
            flameInp.onchange = function () { applyProgressFlameColor(this.value, true); };
        }
        bindHexColorInput(flameHex, flameInp, function () {
            if (flameInp) applyProgressFlameColor(flameInp.value, true, true);
        });
        if (lightningInp) {
            lightningInp.oninput = function () { applyProgressLightningColor(this.value, true); };
            lightningInp.onchange = function () { applyProgressLightningColor(this.value, true); };
        }
        bindHexColorInput(lightningHex, lightningInp, function () {
            if (lightningInp) applyProgressLightningColor(lightningInp.value, true, true);
        });
    })();

    // 设置按钮：显示/隐藏下拉菜单
    $('btnSettings').onclick = function (e) {
        e.stopPropagation();
        var dropdown = $('settingsDropdown');
        if (dropdown.style.display === 'none') {
            closeSettingsSidebars(null);
            clearSettingsSidebarTimer();
            // 打开时动态设置宽度和高度，跟随插件窗口
            var windowWidth = window.innerWidth;
            // 菜单宽度固定为紧凑标题列表，侧边栏向左弹出
            dropdown.style.width = '132px';
            dropdown.style.minWidth = '132px';
            dropdown.style.maxWidth = (windowWidth - 20) + 'px';
            dropdown.style.maxHeight = 'none';
            dropdown.style.overflowY = 'visible';
            dropdown.style.display = 'block';
        } else {
            dropdown.style.display = 'none';
            closeSettingsSidebars(null);
            clearSettingsSidebarTimer();
        }
    };

    // 点击其他地方关闭下拉菜单
    var isPickingFile = false;
    document.onclick = function () {
        if (isPickingFile) return;
        $('settingsDropdown').style.display = 'none';
        closeSettingsSidebars(null);
        clearSettingsSidebarTimer();
    };

    // 插件窗口失去焦点时关闭下拉菜单（点击插件外的 PS 区域）
    window.onblur = function () {
        if (isPickingFile) return;
        $('settingsDropdown').style.display = 'none';
        closeSettingsSidebars(null);
        clearSettingsSidebarTimer();
    };
    window.addEventListener('focus', function () { isPickingFile = false; });
    window.addEventListener('resize', function () {
        closeSettingsSidebars(null);
        clearSettingsSidebarTimer();
    });

    // 阻止下拉菜单内部点击冒泡
    $('settingsDropdown').onclick = function (e) {
        e.stopPropagation();
    };

    // 状态日志框显隐：设置菜单中的按钮控制，选择写入 localStorage 并自动镜像到磁盘
    var LOG_VISIBLE_KEY = 'comfyui-log-visible';
    var PANEL_MIN_HEIGHT_HIDDEN = 670;
    var panelAutoExpandedHeight = 0;
    var panelResizeTimer = null;

    // 计算当前状态下的总面板最小高度：上贴片 + 中间贴片最小 230 + 下贴片 + 间距/内边距
    function measurePanelMinHeight(visible) {
        if (!visible) return PANEL_MIN_HEIGHT_HIDDEN;
        try {
            var body = document.body;
            var topPatch = document.querySelector('.top-patch') || document.querySelector('.topbar');
            var tabbar = document.querySelector('.tab-bar');
            var footer = document.querySelector('.footer');
            if (!body || !topPatch || !tabbar || !footer) return PANEL_MIN_HEIGHT_HIDDEN;
            var bodyCS = window.getComputedStyle(body);
            var tabCS = window.getComputedStyle(tabbar);
            var footerCS = window.getComputedStyle(footer);
            var topPatchH = tabbar.getBoundingClientRect().bottom - topPatch.getBoundingClientRect().top;
            var footerH = footer.getBoundingClientRect().height;
            var padV = (parseFloat(bodyCS.paddingTop) || 0) + (parseFloat(bodyCS.paddingBottom) || 0);
            var tabGap = parseFloat(tabCS.marginBottom) || 0;
            var footerGap = parseFloat(footerCS.marginTop) || 0;
            var needed = padV + topPatchH + tabGap + 230 + footerGap + footerH;
            return Math.max(PANEL_MIN_HEIGHT_HIDDEN, Math.ceil(needed));
        } catch (e) {
            return PANEL_MIN_HEIGHT_HIDDEN;
        }
    }

    function resizePanelContentHeight(height) {
        height = Math.round(height);
        try {
            if (window.__adobe_cep__ && typeof window.__adobe_cep__.resizeContent === 'function') {
                window.__adobe_cep__.resizeContent(Math.round(window.innerWidth || 360), height);
                return true;
            }
        } catch (e) {}
        return false;
    }

    // 自动调整面板最小高度：隐藏日志时 670；显示日志时按实际日志高度增高，避免底部被裁剪
    function syncPanelMinHeight(visible) {
        var needed = measurePanelMinHeight(visible);
        var curH = window.innerHeight || 0;
        if (!visible) {
            if (panelAutoExpandedHeight && curH <= panelAutoExpandedHeight + 2) {
                resizePanelContentHeight(PANEL_MIN_HEIGHT_HIDDEN);
            }
            panelAutoExpandedHeight = 0;
            return needed;
        }
        if (curH < needed) {
            if (resizePanelContentHeight(needed)) panelAutoExpandedHeight = needed;
        }
        return needed;
    }

    function isLogVisible() {
        return localStorage.getItem(LOG_VISIBLE_KEY) === '1';
    }
    function applyLogVisibility(visible, persist) {
        var statusCard = document.querySelector('.footer .status');
        var btn = $('btnToggleLog');
        if (statusCard) statusCard.classList.toggle('log-hidden', !visible);
        if (btn) {
            btn.textContent = visible ? '隐藏状态日志' : '显示状态日志';
            btn.setAttribute('data-log-visible', visible ? '1' : '0');
            btn.title = visible ? '点击隐藏底部状态日志框' : '点击显示底部状态日志框';
            if (visible) {
                btn.style.removeProperty('background');
                btn.style.removeProperty('color');
                btn.style.removeProperty('border-color');
            } else {
                btn.style.setProperty('background', lockColor(), 'important');
                btn.style.setProperty('color', '#ffffff', 'important');
                btn.style.setProperty('border-color', lockColor(), 'important');
            }
        }
        if (persist) {
            localStorage.setItem(LOG_VISIBLE_KEY, visible ? '1' : '0');
            if (window.__prefsFlush) window.__prefsFlush([LOG_VISIBLE_KEY]);
        }
        syncPanelMinHeight(visible);
    }
    $('btnToggleLog').onclick = function () {
        var visible = !isLogVisible();
        applyLogVisibility(visible, true);
        if (visible) log('→ 状态日志已显示', 'info');
    };
    applyLogVisibility(isLogVisible(), false);
    setTimeout(function () { if (isLogVisible()) syncPanelMinHeight(true); }, 150);

    // 日志显示期间，用户手动向下拖拽窗口时自动顶回所需最小高度
    window.addEventListener('resize', function () {
        if (!isLogVisible()) return;
        if (panelResizeTimer) clearTimeout(panelResizeTimer);
        panelResizeTimer = setTimeout(function () {
            panelResizeTimer = null;
            if (!isLogVisible()) return;
            var needed = measurePanelMinHeight(true);
            var curH = window.innerHeight || 0;
            if (curH < needed) {
                if (resizePanelContentHeight(needed)) panelAutoExpandedHeight = needed;
            } else if (panelAutoExpandedHeight && curH > panelAutoExpandedHeight + 2) {
                // 用户自己把面板拉得更高，隐藏日志时不再强制缩回
                panelAutoExpandedHeight = 0;
            }
        }, 80);
    });

    // 合并启停键：将 ComfyUI 启停与任务启停分别合并为单个按钮，状态持久化
    var MERGE_TOGGLES_KEY = 'comfyui-merge-toggles';
    var MERGE_START_COLOR_KEY = 'comfyui-merge-start-color';
    var MERGE_STOP_COLOR_KEY = 'comfyui-merge-stop-color';
    var MERGE_START_COLOR_DEFAULT = '#2e9e5b';
    var MERGE_STOP_COLOR_DEFAULT = '#8a2f2f';
    function isMergeTogglesEnabled() {
        return localStorage.getItem(MERGE_TOGGLES_KEY) === '1';
    }
    function normalizeMergeColor(v, fallback) {
        return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : fallback;
    }
    function getMergeStartColor() {
        return normalizeMergeColor(localStorage.getItem(MERGE_START_COLOR_KEY), MERGE_START_COLOR_DEFAULT);
    }
    function getMergeStopColor() {
        return normalizeMergeColor(localStorage.getItem(MERGE_STOP_COLOR_KEY), MERGE_STOP_COLOR_DEFAULT);
    }
    function setMergedButtonColor(btn, color) {
        if (!btn) return;
        btn.style.setProperty('background', color, 'important');
        btn.style.setProperty('border-color', color, 'important');
        btn.style.setProperty('color', '#ffffff', 'important');
    }
    function syncMergeColorInputs() {
        var s = $('mergeStartColor'), p = $('mergeStopColor');
        var sh = $('mergeStartHex'), ph = $('mergeStopHex');
        if (s) s.value = getMergeStartColor();
        if (p) p.value = getMergeStopColor();
        if (sh && s) sh.value = String(s.value || '').toUpperCase();
        if (ph && p) ph.value = String(p.value || '').toUpperCase();
    }
    function syncMergeHexFromPickers() {
        var s = $('mergeStartColor'), p = $('mergeStopColor');
        var sh = $('mergeStartHex'), ph = $('mergeStopHex');
        if (sh && s) sh.value = String(s.value || '').toUpperCase();
        if (ph && p) ph.value = String(p.value || '').toUpperCase();
    }
    function onMergeColorPickerChange() {
        syncMergeHexFromPickers();
        onMergeColorChange();
    }
    function onMergeColorChange() {
        var s = $('mergeStartColor'), p = $('mergeStopColor');
        if (s) localStorage.setItem(MERGE_START_COLOR_KEY, normalizeMergeColor(s.value, MERGE_START_COLOR_DEFAULT));
        if (p) localStorage.setItem(MERGE_STOP_COLOR_KEY, normalizeMergeColor(p.value, MERGE_STOP_COLOR_DEFAULT));
        refreshMergedComfyButton();
        refreshMergedTaskButton();
    }
    function refreshComfyButtons() {
        var online = false;
        try { online = $('comfyStatus') && $('comfyStatus').getAttribute('data-online') === '1'; } catch (e) {}
        var starting = !!comfyStarting || !!comfyRetrying;
        var stopping = !!comfyStopping;
        var hung = !!comfyHung && !starting && !stopping && !online;
        var startBtn = $('btnStartComfy');
        if (startBtn) {
            if (comfyRetrying) {
                startBtn.textContent = '🔄 重试中…';
                startBtn.title = '正在清理无响应进程并重新启动';
            } else {
                startBtn.textContent = hung ? '🔄 重试 ComfyUI' : '🚀 启动 ComfyUI';
                startBtn.title = hung ? '清除卡死的 ComfyUI 进程并重新启动' : '启动本地 ComfyUI';
            }
            startBtn.disabled = starting || stopping;
        }
        var stopBtn = $('btnStopComfy');
        if (stopBtn) stopBtn.disabled = starting || stopping;
        refreshMergedComfyButton();
    }
    function refreshMergedComfyButton() {
        var btn = $('btnComfyToggle');
        if (!btn) return;
        var online = false;
        try { online = $('comfyStatus') && $('comfyStatus').getAttribute('data-online') === '1'; } catch (e) {}
        var stopping = !!comfyStopping;
        var starting = !!comfyStarting || !!comfyRetrying;
        var showStop = stopping || (!starting && online);
        var hung = !!comfyHung && !starting && !stopping && !online;
        btn.classList.remove('success', 'danger');
        if (showStop) {
            btn.classList.add('danger');
            btn.textContent = '⏹️ 结束 ComfyUI';
            btn.title = '结束本地 ComfyUI';
        } else if (starting) {
            btn.classList.add('success');
            btn.textContent = comfyRetrying ? '🔄 正在重试 ComfyUI…' : '🚀 启动 ComfyUI';
            btn.title = comfyRetrying ? '正在清理无响应进程并重新启动' : '正在启动本地 ComfyUI…';
        } else if (hung) {
            btn.classList.add('success');
            btn.textContent = '🔄 重试 ComfyUI';
            btn.title = '清除卡死的 ComfyUI 进程并重新启动';
        } else {
            btn.classList.add('success');
            btn.textContent = '🚀 启动 ComfyUI';
            btn.title = '启动本地 ComfyUI';
        }
        btn.disabled = starting || stopping;
        setMergedButtonColor(btn, showStop ? getMergeStopColor() : getMergeStartColor());
    }
    function refreshMergedTaskButton() {
        var btn = $('btnTaskToggle');
        if (!btn) return;
        var busy = !!taskBusy;
        btn.classList.remove('success', 'danger');
        if (busy) {
            btn.classList.add('danger');
            btn.textContent = '取消任务';
            btn.title = '取消当前任务';
            btn.disabled = $('btnCancel') ? !!$('btnCancel').disabled : false;
        } else {
            btn.classList.add('success');
            btn.textContent = '启动任务';
            btn.title = '启动当前任务';
            btn.disabled = $('btnRun') ? !!$('btnRun').disabled : true;
        }
        setMergedButtonColor(btn, busy ? getMergeStopColor() : getMergeStartColor());
    }
    function setMergeDisplay(el, show) {
        if (!el) return;
        if (show) el.style.removeProperty('display');
        else el.style.display = 'none';
    }
    function applyMergeToggles(enabled, persist) {
        var btn = $('btnToggleMerge');
        if (btn) {
            btn.setAttribute('data-merge', enabled ? '1' : '0');
            btn.textContent = enabled ? '分离启停键' : '合并启停键';
            btn.title = enabled ? '点击关闭合并启停键' : '点击开启合并启停键';
            if (enabled) {
                btn.style.setProperty('background', lockColor(), 'important');
                btn.style.setProperty('color', '#ffffff', 'important');
                btn.style.setProperty('border-color', lockColor(), 'important');
            } else {
                btn.style.removeProperty('background');
                btn.style.removeProperty('color');
                btn.style.removeProperty('border-color');
            }
        }
        setMergeDisplay($('btnStartComfy'), !enabled);
        setMergeDisplay($('btnStopComfy'), !enabled);
        setMergeDisplay($('btnComfyToggle'), enabled);
        setMergeDisplay($('btnRun'), !enabled);
        setMergeDisplay($('btnCancel'), !enabled);
        setMergeDisplay($('btnTaskToggle'), enabled);
        setMergeDisplay($('mergeColorPicker'), enabled);
        syncMergeColorInputs();
        refreshComfyButtons();
        refreshMergedTaskButton();
        if (persist) {
            localStorage.setItem(MERGE_TOGGLES_KEY, enabled ? '1' : '0');
            if (window.__prefsFlush) window.__prefsFlush([MERGE_TOGGLES_KEY]);
        }
    }
    $('btnToggleMerge').onclick = function () {
        var enabled = !isMergeTogglesEnabled();
        applyMergeToggles(enabled, true);
        log(enabled ? '→ 已开启合并启停键' : '→ 已关闭合并启停键', 'info');
    };
    $('btnComfyToggle').onclick = function () {
        if (this.disabled) return;
        var online = false;
        try { online = $('comfyStatus') && $('comfyStatus').getAttribute('data-online') === '1'; } catch (e) {}
        if (online) {
            if (typeof $('btnStopComfy').onclick === 'function') $('btnStopComfy').onclick();
        } else {
            if (typeof $('btnStartComfy').onclick === 'function') $('btnStartComfy').onclick();
        }
    };
    $('btnTaskToggle').onclick = function () {
        if (this.disabled) return;
        if (taskBusy) {
            if ($('btnCancel') && !$('btnCancel').disabled && typeof $('btnCancel').onclick === 'function') $('btnCancel').onclick();
        } else {
            if ($('btnRun') && !$('btnRun').disabled && typeof $('btnRun').onclick === 'function') $('btnRun').onclick();
        }
    };
    if ($('mergeStartColor')) {
        $('mergeStartColor').oninput = onMergeColorPickerChange;
        $('mergeStartColor').onchange = onMergeColorPickerChange;
    }
    if ($('mergeStopColor')) {
        $('mergeStopColor').oninput = onMergeColorPickerChange;
        $('mergeStopColor').onchange = onMergeColorPickerChange;
    }
    bindHexColorInput($('mergeStartHex'), $('mergeStartColor'), function () { onMergeColorChange(); });
    bindHexColorInput($('mergeStopHex'), $('mergeStopColor'), function () { onMergeColorChange(); });
    try {
        var comfyStatusEl = $('comfyStatus');
        if (comfyStatusEl && window.MutationObserver) {
            new MutationObserver(function () { refreshComfyButtons(); })
                .observe(comfyStatusEl, { attributes: true, attributeFilter: ['data-online'] });
        }
    } catch (e) {}
    applyMergeToggles(isMergeTogglesEnabled(), false);

    // 在线更新：检查 GitHub / 国内镜像连通性 → 下载 main 分支压缩包 → 解压覆盖安装目录 → 刷新插件
    function showOnlineUpdateToast(msg, isErr) {
        var el = $('onlineUpdateToast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'onlineUpdateToast';
            el.className = 'ps-toast';
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.className = 'ps-toast show' + (isErr ? ' err' : '');
        clearTimeout(el._hideTimer);
        el._hideTimer = setTimeout(function () { el.className = 'ps-toast'; }, 3200);
    }
    function setOnlineUpdateStatus(msg, color) {
        var el = $('onlineUpdateStatus');
        if (!el) return;
        if (msg) {
            el.style.display = 'block';
            el.textContent = msg;
            el.style.setProperty('color', color || '#888', 'important');
        } else {
            el.style.display = 'none';
            el.textContent = '';
        }
    }
    function resetOnlineUpdateButton() {
        var btn = $('btnOnlineUpdate');
        if (!btn) return;
        btn.disabled = false;
        btn.textContent = '在线更新';
        btn.style.opacity = '1';
    }
    // 自动更新：默认开启，每 24 小时首次打开插件时检查一次仓库与本地目录哈希
    var AUTO_UPDATE_KEY = 'comfyui-auto-update';
    var AUTO_UPDATE_LAST_KEY = 'comfyui-auto-update-last';
    var AUTO_UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;
    function isAutoUpdateEnabled() {
        try { return localStorage.getItem(AUTO_UPDATE_KEY) !== '0'; } catch (e) { return true; }
    }
    function markAutoUpdateChecked(ts) {
        try {
            localStorage.setItem(AUTO_UPDATE_LAST_KEY, String(ts || Date.now()));
            if (window.__prefsFlush) window.__prefsFlush([AUTO_UPDATE_LAST_KEY]);
        } catch (e) {}
        renderAutoUpdateNext();
    }
    function getAutoUpdateLast() {
        try { return parseInt(localStorage.getItem(AUTO_UPDATE_LAST_KEY) || '0', 10) || 0; } catch (e) { return 0; }
    }
    function formatAutoUpdateTime(ts) {
        var d = new Date(ts);
        var pad = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
            ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    function renderAutoUpdateNext() {
        var el = $('autoUpdateNextCheck');
        if (!el) return;
        if (!isAutoUpdateEnabled()) {
            el.textContent = '下次检测时间：自动更新已关闭';
            return;
        }
        if (window.__onlineUpdating) {
            el.textContent = '下次检测时间：正在检测…';
            return;
        }
        var last = getAutoUpdateLast();
        var next = last > 0 ? last + AUTO_UPDATE_INTERVAL_MS : 0;
        if (next > Date.now()) {
            el.textContent = '下次检测时间：' + formatAutoUpdateTime(next);
        } else {
            el.textContent = '下次检测时间：下次打开插件时';
        }
    }
    function onlineUpdateTargetDir() {
        var targetDir = '';
        try {
            targetDir = (window.PS && window.PS.extensionPath) ? window.PS.extensionPath() : '';
            targetDir = String(targetDir || '').replace(/^\/+([A-Za-z]:)/, '$1');
        } catch (eDir) {}
        return targetDir;
    }
    (function initAutoUpdateCheckbox() {
        var chk = $('autoUpdateChk');
        if (!chk) return;
        chk.checked = isAutoUpdateEnabled();
        renderAutoUpdateNext();
        chk.onchange = function () {
            localStorage.setItem(AUTO_UPDATE_KEY, chk.checked ? '1' : '0');
            if (window.__prefsFlush) window.__prefsFlush([AUTO_UPDATE_KEY]);
            renderAutoUpdateNext();
            diag('auto update toggled: ' + chk.checked);
        };
    })();
    $('btnOnlineUpdate').onclick = function () {
        if (window.__onlineUpdating) return;
        var btn = $('btnOnlineUpdate');
        if (!window.PanelUpdater || typeof window.PanelUpdater.update !== 'function') {
            diag('online update unavailable: PanelUpdater not loaded');
            log('✗ 在线更新失败：网络状态不佳，请重试（更新模块未加载）', 'err');
            setOnlineUpdateStatus('网络状态不佳，请重试', '#f48771');
            showOnlineUpdateToast('网络状态不佳，请重试', true);
            return;
        }
        var targetDir = onlineUpdateTargetDir();
        window.__onlineUpdating = true;
        btn.disabled = true;
        btn.textContent = '在线更新中…';
        btn.style.opacity = '0.7';
        setOnlineUpdateStatus('正在检查网络与 GitHub 仓库连通状态…', '#f4c95d');
        renderAutoUpdateNext();
        log('→ 正在检查网络与 GitHub 仓库连通状态…', 'info');
        diag('online update start, targetDir=' + targetDir);
        window.PanelUpdater.update({
            targetDir: targetDir,
            skipIfSame: true,
            onProgress: function (msg, level) {
                var cls = level === 'warn' ? 'warn' : 'info';
                log(msg, cls);
                setOnlineUpdateStatus(msg, level === 'warn' ? '#f4c95d' : '#a0a8c0');
            }
        }).then(function (res) {
            markAutoUpdateChecked();
            if (res.upToDate) {
                window.__onlineUpdating = false;
                resetOnlineUpdateButton();
                log('✓ 当前已是最新版本', 'ok');
                diag('online update: up to date, hash=' + res.hash);
                setOnlineUpdateStatus('当前已是最新版本', '#58d68d');
                showOnlineUpdateToast('当前已是最新版本', false);
                return;
            }
            log('✓ 已从 ' + res.source + ' 下载并覆盖 ' + res.files + ' 个文件', 'ok');
            log('→ 更新完成，正在刷新插件…', 'ok');
            setOnlineUpdateStatus('更新完成，正在刷新插件…', '#58d68d');
            showOnlineUpdateToast('在线更新完成，正在刷新插件…', false);
            diag('online update ok: source=' + res.source + ', files=' + res.files + ', hash=' + res.hash);
            setTimeout(function () {
                try { window.location.reload(); } catch (eReload) { window.location.href = window.location.href; }
            }, 900);
        }).catch(function (e) {
            window.__onlineUpdating = false;
            resetOnlineUpdateButton();
            renderAutoUpdateNext();
            var msg = (e && e.message) ? e.message : String(e);
            diag('online update failed: ' + msg + (e && e.details ? ' | ' + e.details.join(' | ') : ''));
            if (e && e.code === 'LOCAL') {
                log('✗ 在线更新失败：' + msg, 'err');
                setOnlineUpdateStatus('更新失败：' + msg, '#f48771');
                showOnlineUpdateToast('更新失败：' + msg, true);
            } else {
                log('✗ 在线更新失败：网络状态不佳，请重试' + (msg ? '（' + msg + '）' : ''), 'err');
                setOnlineUpdateStatus('网络状态不佳，请重试', '#f48771');
                showOnlineUpdateToast('网络状态不佳，请重试', true);
            }
        });
    };

    // 自动更新检查：24 小时内只检查一次，仓库与本地目录哈希一致则跳过，有更新自动覆盖并刷新
    function autoUpdateTick() {
        if (window.__onlineUpdating) return;
        if (!isAutoUpdateEnabled()) return;
        var last = 0;
        try { last = parseInt(localStorage.getItem(AUTO_UPDATE_LAST_KEY) || '0', 10) || 0; } catch (eLast) {}
        var now = Date.now();
        if (last > 0 && now - last < AUTO_UPDATE_INTERVAL_MS) return;
        if (!window.PanelUpdater || typeof window.PanelUpdater.update !== 'function') return;
        var targetDir = onlineUpdateTargetDir();
        if (!targetDir) return;
        var btn = $('btnOnlineUpdate');
        window.__onlineUpdating = true;
        renderAutoUpdateNext();
        if (btn) {
            btn.disabled = true;
            btn.textContent = '自动更新中…';
            btn.style.opacity = '0.7';
        }
        setOnlineUpdateStatus('自动更新：正在检查仓库更新…', '#f4c95d');
        log('→ 自动更新：正在检查仓库更新…', 'info');
        diag('auto update check start, targetDir=' + targetDir);
        window.PanelUpdater.update({
            targetDir: targetDir,
            skipIfSame: true,
            onProgress: function (msg, level) {
                log(msg, level === 'warn' ? 'warn' : 'info');
                setOnlineUpdateStatus(msg, level === 'warn' ? '#f4c95d' : '#a0a8c0');
            }
        }).then(function (res) {
            markAutoUpdateChecked();
            if (res.upToDate) {
                window.__onlineUpdating = false;
                resetOnlineUpdateButton();
                log('✓ 自动更新：当前已是最新版本', 'ok');
                diag('auto update up to date, hash=' + res.hash);
                setOnlineUpdateStatus('自动更新：已是最新版本', '#58d68d');
                return;
            }
            log('✓ 自动更新：已从 ' + res.source + ' 下载并覆盖 ' + res.files + ' 个文件，正在刷新插件…', 'ok');
            diag('auto update applied: source=' + res.source + ', files=' + res.files + ', hash=' + res.hash);
            setOnlineUpdateStatus('自动更新完成，正在刷新插件…', '#58d68d');
            showOnlineUpdateToast('自动更新完成，正在刷新插件…', false);
            setTimeout(function () {
                try { window.location.reload(); } catch (eReload) { window.location.href = window.location.href; }
            }, 900);
        }).catch(function (e) {
            window.__onlineUpdating = false;
            resetOnlineUpdateButton();
            markAutoUpdateChecked();
            var msg = (e && e.message) ? e.message : String(e);
            diag('auto update failed: ' + msg + (e && e.details ? ' | ' + e.details.join(' | ') : ''));
            log('⚠ 自动更新检查失败：' + msg + '（可手动点击「在线更新」重试）', 'warn');
            setOnlineUpdateStatus('自动更新检查失败，可手动点击在线更新重试', '#f4c95d');
        });
    }
    setTimeout(autoUpdateTick, 1500);
    setInterval(renderAutoUpdateNext, 30000);

    // 主题切换
    function applyTheme(theme) {
        // 自定义主题：从 localStorage 读取
        if (theme === 'custom') {
            var savedCustom = localStorage.getItem('comfyui-custom-theme');
            if (savedCustom) {
                try {
                    var custom = JSON.parse(savedCustom);
                    var t = custom;
                    // 更新全局主题颜色
                    currentThemeColors = t;
                    refreshResizeLockUI();
                    document.body.style.background = t.bg;
                    document.body.style.color = t.text;
                    var style = document.createElement('style');
                    style.id = 'dynamic-theme-style';
                    style.textContent = `
                        .top-patch, .card, .config-card, .footer { background: ${t.panel} !important; border-color: ${t.border} !important; border-radius: 10px !important; }
            .config-card > .config-block:not(:first-child) { border-top-color: ${t.border} !important; }
            #customThemePicker, #themeBgPicker, #lockColorPicker, #fontPicker, #psScriptPicker, #updateArea { border-top-color: ${t.border} !important; }
            .card label, .config-card label { color: ${t.textDim} !important; }
                        .title { color: ${t.text} !important; }
            h3 { color: ${t.text} !important; }
            #tab-help b, #tab-help p { color: ${t.textDim} !important; }
            #tab-help b { color: ${t.text} !important; }
            input::placeholder, textarea::placeholder, select::placeholder { color: ${t.textDim} !important; opacity: 0.5; }
            #livepaintCanvas { background: ${t.bg} !important; }
            .ref-img-header img, .ref-img-preview, .ref-thumb { background: ${t.bg} !important; }
                        .subtitle { color: ${t.textDim} !important; }
                        input, select, textarea { background: ${t.bg} !important; color: ${t.text} !important; border-color: ${t.border} !important; }
                        .footer .log { background: ${t.logBg} !important; color: ${t.text} !important; border-color: ${t.border} !important; }
                        .tab-bar { background: ${t.bg} !important; border-color: ${t.border} !important; }
                        .tab-btn { color: ${t.textDim} !important; }
                        .tab-btn.active { color: var(--lock-color, #4a7dff) !important; }
                        #comfyStatus.disconnected { color: #e74c3c !important; }
                        .ok { color: #4CAF50 !important; }
                        .err { color: #e74c3c !important; }
                        .info { color: #2196F3 !important; }
                        #settingsDropdown { background: ${t.panel} !important; border-color: ${t.border} !important; }
                        #settingsDropdown label { color: ${t.text} !important; }
                        #settingsDropdown div { color: ${t.textDim} !important; }
            #settingsDropdown span { color: ${t.textDim} !important; }
                        .theme-option:hover, .settings-group-title:hover, .settings-group.open > .settings-group-title { background: ${t.border}40 !important; }
                        .wf-item { background: ${t.bg} !important; border-color: ${t.border} !important; color: ${t.text} !important; }
                        .wf-item.active { background: var(--lock-color-soft, #22314f) !important; border-color: var(--lock-color, #4a7dff) !important; }
                        #livepaintCanvas { background: ${t.bg} !important; border: 1px solid ${t.border} !important; }
            #livepaintCanvas * { color: ${t.textDim} !important; }
            .hint, .config-card .hint { color: ${t.textDim} !important; }
            .opt, label.opt { color: ${t.text} !important; }
            #customThemePicker label, #fontPicker label { color: ${t.text} !important; }
            #customThemePicker span, #fontPicker span { color: ${t.text} !important; }
            #outpaintHint, .hint-text { color: ${t.textDim} !important; }
            #tab-livepaint p { color: ${t.textDim} !important; }
            #runTime { color: ${t.textDim} !important; }
            html { --theme-border: ${t.border}; --theme-bg: ${t.bg}; --theme-panel: ${t.panel}; --theme-text: ${t.text}; }
            .ref-thumb, .vref-thumb { border: 1px solid ${t.border} !important; background: ${t.bg} !important; }
                        .ring-bg { stroke: ${t.border} !important; }
                        .mon-name, .mon-val { color: ${t.textDim} !important; }
                        .progress-wrap { background: ${t.bg} !important; border-color: ${t.border} !important; }
                        .progress-status { color: ${t.textDim} !important; }
            #startProgressText { color: ${t.textDim} !important; }
                        button.btn:not(.primary):not(.danger):not(.success), #btnAddPsScript, #btnDelPsScript { background: ${t.border} !important; color: ${t.text} !important; border-color: ${t.border} !important; }
                        button.btn:not(.primary):not(.danger):not(.success):hover { background: ${t.panel} !important; filter: brightness(1.2); }
                        ::-webkit-scrollbar { width: 12px !important; }
                        ::-webkit-scrollbar-track { background: ${t.bg} !important; border-radius: 999px !important; margin: 10px 0 !important; }
                        ::-webkit-scrollbar-thumb { background: ${t.border} !important; border-radius: 999px !important; border: 2px solid ${t.bg} !important; }
                        ::-webkit-scrollbar-thumb:hover { background: ${t.panel} !important; }
                        ::-webkit-scrollbar-button { display: none !important; }
                    `;
                    var oldStyle = document.getElementById('dynamic-theme-style');
                    if (oldStyle) oldStyle.remove();
                    document.head.appendChild(style);
                    localStorage.setItem('comfyui-theme', 'custom');
                    if (window.__prefsFlush) window.__prefsFlush(['comfyui-theme', 'comfyui-custom-theme']);
                    // 手动设置 PS 脚本按钮样式
                    var btnRun = document.getElementById('btnRunPsScript');
                    if (btnRun) {
                        btnRun.style.background = t.border;
                        btnRun.style.color = t.text;
                        btnRun.style.border = 'none';
                        btnRun.style.outline = 'none';
                    }
                    var btnAdd = document.getElementById('btnAddPsScript');
                    if (btnAdd) {
                        btnAdd.style.background = t.bg;
                        btnAdd.style.color = t.text;
                        btnAdd.style.border = '1px solid ' + t.border;
                        btnAdd.style.outline = 'none';
                    }
                    var btnDel = document.getElementById('btnDelPsScript');
                    if (btnDel) {
                        btnDel.style.background = t.bg;
                        btnDel.style.color = t.text;
                        btnDel.style.border = '1px solid ' + t.border;
                        btnDel.style.outline = 'none';
                    }
                    // 显示自定义颜色选择器
                    $('customThemePicker').style.display = 'block';
                    // 更新所有已生成的参考图/参考视频缩略图的颜色
                    document.querySelectorAll('.ref-thumb, .vref-thumb').forEach(function(el) {
                        el.style.border = '1px solid ' + currentThemeColors.border;
                        el.style.background = currentThemeColors.bg;
                        var svg = el.querySelector('svg');
                        if (svg) svg.setAttribute('fill', currentThemeColors.textDim);
                    });
                    refreshThemeBgStyle();
                    return;
                } catch (e) {}
            }
        }

        // 主题配色方案
        var themes = {
            'default': {
                bg: '#1e1e24',
                panel: '#282833',
                border: '#3a3a48',
                text: '#c9c9d6',
                textDim: '#888',
                logBg: '#1a1a20'
            },
            'space-blue': {
                bg: '#0d1b2a',
                panel: '#1b263b',
                border: '#415a77',
                text: '#e0e1dd',
                textDim: '#778da9',
                logBg: '#0d1b2a'
            },
            'black': {
                bg: '#000000',
                panel: '#1a1a1a',
                border: '#333333',
                text: '#ffffff',
                textDim: '#888888',
                logBg: '#0a0a0a'
            },
            'gray': {
                bg: '#2d2d2d',
                panel: '#3d3d3d',
                border: '#555555',
                text: '#e0e0e0',
                textDim: '#999999',
                logBg: '#252525'
            },
            'white': {
                bg: '#ffffff',
                panel: '#f5f5f5',
                border: '#cccccc',
                text: '#222222',
                textDim: '#333333',
                logBg: '#fafafa'
            }
        };

        var t = themes[theme] || themes['default'];

        // 更新全局主题颜色
        currentThemeColors = t;
        refreshResizeLockUI();

        document.body.style.background = t.bg;
        document.body.style.color = t.text;

        // 同步更新所有卡片/面板/输入框/日志框的颜色
        var style = document.createElement('style');
        style.id = 'dynamic-theme-style';
        style.textContent = `
            .top-patch, .card, .config-card, .footer { background: ${t.panel} !important; border-color: ${t.border} !important; border-radius: 10px !important; }
            .config-card > .config-block:not(:first-child) { border-top-color: ${t.border} !important; }
            #customThemePicker, #themeBgPicker, #lockColorPicker, #fontPicker, #psScriptPicker, #updateArea { border-top-color: ${t.border} !important; }
            .card label, .config-card label { color: ${t.textDim} !important; }
            .title { color: ${t.text} !important; }
            h3 { color: ${t.text} !important; }
            #tab-help b, #tab-help p { color: ${t.textDim} !important; }
            #tab-help b { color: ${t.text} !important; }
            input::placeholder, textarea::placeholder, select::placeholder { color: ${t.textDim} !important; opacity: 0.5; }
            #livepaintCanvas { background: ${t.bg} !important; }
            .ref-img-header img, .ref-img-preview, .ref-thumb { background: ${t.bg} !important; }
            .subtitle { color: ${t.textDim} !important; }
            input, select, textarea { background: ${t.bg} !important; color: ${t.text} !important; border-color: ${t.border} !important; }
            .footer .log { background: ${t.logBg} !important; color: ${t.text} !important; border-color: ${t.border} !important; }
            .tab-bar { background: ${t.bg} !important; border-color: ${t.border} !important; }
            .tab-btn { color: ${t.textDim} !important; }
            .tab-btn.active { color: var(--lock-color, #4a7dff) !important; }
            #comfyStatus.disconnected { color: #e74c3c !important; }
            .ok { color: #4CAF50 !important; }
            .err { color: #e74c3c !important; }
            .info { color: #2196F3 !important; }
            #settingsDropdown { background: ${t.panel} !important; border-color: ${t.border} !important; }
            #settingsDropdown label { color: ${t.text} !important; }
            #settingsDropdown div { color: ${t.textDim} !important; }
            #settingsDropdown span { color: ${t.textDim} !important; }
            .theme-option:hover, .settings-group-title:hover, .settings-group.open > .settings-group-title { background: ${t.border}40 !important; }
            .wf-item { background: ${t.bg} !important; border-color: ${t.border} !important; color: ${t.text} !important; }
            .wf-item.active { background: var(--lock-color-soft, #22314f) !important; border-color: var(--lock-color, #4a7dff) !important; }
            #livepaintCanvas { background: ${t.bg} !important; border: 1px solid ${t.border} !important; }
            #livepaintCanvas * { color: ${t.textDim} !important; }
            .hint, .config-card .hint { color: ${t.textDim} !important; }
            .opt, label.opt { color: ${t.text} !important; }
            #customThemePicker label, #fontPicker label { color: ${t.text} !important; }
            #customThemePicker span, #fontPicker span { color: ${t.text} !important; }
            #outpaintHint, .hint-text { color: ${t.textDim} !important; }
            #tab-livepaint p { color: ${t.textDim} !important; }
            #runTime { color: ${t.textDim} !important; }
            html { --theme-border: ${t.border}; --theme-bg: ${t.bg}; --theme-panel: ${t.panel}; --theme-text: ${t.text}; }
            .ref-thumb, .vref-thumb { border: 1px solid ${t.border} !important; background: ${t.bg} !important; }
            .ring-bg { stroke: ${t.border} !important; }
            .mon-name, .mon-val { color: ${t.textDim} !important; }
            ::-webkit-scrollbar { width: 12px !important; }
            ::-webkit-scrollbar-track { background: ${t.bg} !important; border-radius: 999px !important; }
            ::-webkit-scrollbar-thumb { background: ${t.border} !important; border-radius: 999px !important; border: 2px solid ${t.bg} !important; }
            ::-webkit-scrollbar-thumb:hover { background: ${t.panel} !important; }
            ::-webkit-scrollbar-button { display: none !important; }
            ::-webkit-scrollbar-button:vertical:start:decrement, *::-webkit-scrollbar-button:vertical:start:decrement { display: none !important; }
            ::-webkit-scrollbar-button:vertical:end:increment, *::-webkit-scrollbar-button:vertical:end:increment { display: none !important; }
            ::-webkit-scrollbar-button:vertical:start:increment, *::-webkit-scrollbar-button:vertical:start:increment,
            ::-webkit-scrollbar-button:vertical:end:decrement, *::-webkit-scrollbar-button:vertical:end:decrement { display: none !important; }
            .progress-wrap { background: ${t.bg} !important; border-color: ${t.border} !important; }
            .progress-status { color: ${t.textDim} !important; }
            #startProgressText { color: ${t.textDim} !important; }
            button.btn:not(.primary):not(.danger):not(.success), #btnAddPsScript, #btnDelPsScript { background: ${t.border} !important; color: ${t.text} !important; border-color: ${t.border} !important; }
            button.btn:not(.primary):not(.danger):not(.success):hover { background: ${t.panel} !important; filter: brightness(1.2); }
            button#btnRunPsScript { background: ${t.border} !important; color: ${t.text} !important; border: none !important; outline: none !important; }
            button#btnRunPsScript:hover { filter: brightness(1.2); }
            button#btnAddPsScript, button#btnDelPsScript { background: ${t.bg} !important; color: ${t.text} !important; border: 1px solid ${t.border} !important; outline: none !important; }
        `;
        // 移除旧的动态样式
        var oldStyle = document.getElementById('dynamic-theme-style');
        if (oldStyle) oldStyle.remove();
        document.head.appendChild(style);

        // 手动设置 PS 脚本按钮样式
        var btnRun = document.getElementById('btnRunPsScript');
        if (btnRun) {
            btnRun.style.background = t.border;
            btnRun.style.color = t.text;
            btnRun.style.border = 'none';
            btnRun.style.outline = 'none';
        }
        var btnAdd = document.getElementById('btnAddPsScript');
        if (btnAdd) {
            btnAdd.style.background = t.bg;
            btnAdd.style.color = t.text;
            btnAdd.style.border = '1px solid ' + t.border;
            btnAdd.style.outline = 'none';
        }
        var btnDel = document.getElementById('btnDelPsScript');
        if (btnDel) {
            btnDel.style.background = t.bg;
            btnDel.style.color = t.text;
            btnDel.style.border = '1px solid ' + t.border;
            btnDel.style.outline = 'none';
        }

        // 保存到 localStorage
        localStorage.setItem('comfyui-theme', theme);
        if (window.__prefsFlush) window.__prefsFlush(['comfyui-theme']);

        // 更新所有已生成的参考图/参考视频缩略图的颜色
        document.querySelectorAll('.ref-thumb, .vref-thumb').forEach(function(el) {
            el.style.background = currentThemeColors.bg;
            el.style.border = '1px solid ' + currentThemeColors.border;
            // 视频缩略图的播放图标颜色
            var svg = el.querySelector('svg');
            if (svg) svg.setAttribute('fill', currentThemeColors.textDim);
        });
        refreshThemeBgStyle();
    }

    // 从 localStorage 恢复主题
    var savedTheme = localStorage.getItem('comfyui-theme') || 'default';
    applyTheme(savedTheme);
    // 设置单选按钮状态
    document.querySelectorAll('input[name="theme"]').forEach(function (radio) {
        if (radio.value === savedTheme) radio.checked = true;
    });
    // 显示自定义颜色选择器（如果是自定义主题）
    if (savedTheme === 'custom') {
        $('customThemePicker').style.display = 'block';
    }

    // 主题单选按钮事件
    document.querySelectorAll('input[name="theme"]').forEach(function (radio) {
        radio.onchange = function () {
            applyTheme(this.value);
            log('→ 主题已切换为：' + this.nextSibling.textContent.trim(), 'info');
            // 显示/隐藏自定义颜色选择器
            $('customThemePicker').style.display = (this.value === 'custom') ? 'block' : 'none';
        };
    });

    // 点击整个主题选项时选中单选按钮
    document.querySelectorAll('.theme-option').forEach(function (option) {
        option.onclick = function () {
            var radio = this.querySelector('input[type="radio"]');
            if (radio) {
                radio.checked = true;
                radio.onchange();
            }
        };
    });

    // 自定义颜色选择器事件
    function applyCustomTheme() {
        var customColors = {
            bg: $('customBg').value,
            panel: $('customPanel').value,
            border: $('customBorder').value,
            text: $('customText').value,
            textDim: $('customTextDim').value,
            logBg: $('customBg').value
        };
        // 保存到 localStorage
        localStorage.setItem('comfyui-custom-theme', JSON.stringify(customColors));
        if (window.__prefsFlush) window.__prefsFlush(['comfyui-custom-theme', 'comfyui-theme']);
        // 应用自定义主题
        // 更新全局主题颜色
        currentThemeColors = customColors;
        refreshResizeLockUI();

        document.body.style.background = customColors.bg;
        document.body.style.color = customColors.text;
        // 更新动态样式
        var oldStyle = document.getElementById('dynamic-theme-style');
        if (oldStyle) oldStyle.remove();
        var style = document.createElement('style');
        style.id = 'dynamic-theme-style';
        style.textContent = `
            .top-patch, .card, .config-card, .footer { background: ${customColors.panel} !important; border-color: ${customColors.border} !important; border-radius: 10px !important; }
            .config-card > .config-block:not(:first-child) { border-top-color: ${customColors.border} !important; }
            #customThemePicker, #themeBgPicker, #lockColorPicker, #fontPicker, #psScriptPicker, #updateArea { border-top-color: ${customColors.border} !important; }
            .card label, .config-card label { color: ${customColors.textDim} !important; }
            .title { color: ${customColors.text} !important; }
            h3 { color: ${customColors.text} !important; }
            #tab-help b, #tab-help p { color: ${customColors.textDim} !important; }
            #tab-help b { color: ${customColors.text} !important; }
            input::placeholder, textarea::placeholder, select::placeholder { color: ${customColors.textDim} !important; opacity: 0.5; }
            #livepaintCanvas { background: ${customColors.bg} !important; }
            .ref-img-header img, .ref-img-preview, .ref-thumb { background: ${customColors.bg} !important; }
            .subtitle { color: ${customColors.textDim} !important; }
            input, select, textarea { background: ${customColors.bg} !important; color: ${customColors.text} !important; border-color: ${customColors.border} !important; }
            .footer .log { background: ${customColors.logBg} !important; color: ${customColors.text} !important; border-color: ${customColors.border} !important; }
            .tab-bar { background: ${customColors.bg} !important; border-color: ${customColors.border} !important; }
            .tab-btn { color: ${customColors.textDim} !important; }
            .tab-btn.active { color: var(--lock-color, #4a7dff) !important; }
            #comfyStatus.disconnected { color: #e74c3c !important; }
            .ok { color: #4CAF50 !important; }
            .err { color: #e74c3c !important; }
            .info { color: #2196F3 !important; }
            #settingsDropdown { background: ${customColors.panel} !important; border-color: ${customColors.border} !important; }
            #settingsDropdown label { color: ${customColors.text} !important; }
            #settingsDropdown div { color: ${customColors.textDim} !important; }
            #settingsDropdown span { color: ${customColors.textDim} !important; }
            .theme-option:hover, .settings-group-title:hover, .settings-group.open > .settings-group-title { background: ${customColors.border}40 !important; }
            .wf-item { background: ${customColors.bg} !important; border-color: ${customColors.border} !important; color: ${customColors.text} !important; }
            .wf-item.active { background: var(--lock-color-soft, #22314f) !important; border-color: var(--lock-color, #4a7dff) !important; }
            #livepaintCanvas { background: ${customColors.bg} !important; border: 1px solid ${customColors.border} !important; }
            #livepaintCanvas * { color: ${customColors.textDim} !important; }
            .hint, .config-card .hint { color: ${customColors.textDim} !important; }
            .opt, label.opt { color: ${customColors.text} !important; }
            #customThemePicker label, #fontPicker label { color: ${customColors.text} !important; }
            #customThemePicker span, #fontPicker span { color: ${customColors.text} !important; }
            #outpaintHint, .hint-text { color: ${customColors.textDim} !important; }
            #tab-livepaint p { color: ${customColors.textDim} !important; }
            #runTime { color: ${customColors.textDim} !important; }
            html { --theme-border: ${customColors.border}; --theme-bg: ${customColors.bg}; --theme-panel: ${customColors.panel}; --theme-text: ${customColors.text}; }
            .ref-thumb, .vref-thumb { border: 1px solid ${customColors.border} !important; background: ${customColors.bg} !important; }
            .ring-bg { stroke: ${customColors.border} !important; }
            .mon-name, .mon-val { color: ${customColors.textDim} !important; }
            ::-webkit-scrollbar { width: 12px !important; }
            ::-webkit-scrollbar-track { background: ${customColors.bg} !important; border-radius: 999px !important; margin: 10px 0 !important; }
            ::-webkit-scrollbar-thumb { background: ${customColors.border} !important; border-radius: 999px !important; border: 2px solid ${customColors.bg} !important; }
            ::-webkit-scrollbar-thumb:hover { background: ${customColors.panel} !important; }
            ::-webkit-scrollbar-button { display: none !important; }
            ::-webkit-scrollbar-button:vertical:start:decrement, *::-webkit-scrollbar-button:vertical:start:decrement { display: none !important; }
            ::-webkit-scrollbar-button:vertical:end:increment, *::-webkit-scrollbar-button:vertical:end:increment { display: none !important; }
            ::-webkit-scrollbar-button:vertical:start:increment, *::-webkit-scrollbar-button:vertical:start:increment,
            ::-webkit-scrollbar-button:vertical:end:decrement, *::-webkit-scrollbar-button:vertical:end:decrement { display: none !important; }
            .progress-wrap { background: ${customColors.bg} !important; border-color: ${customColors.border} !important; }
            .progress-status { color: ${customColors.textDim} !important; }
            #startProgressText { color: ${customColors.textDim} !important; }
            button.btn:not(.primary):not(.danger):not(.success), #btnAddPsScript, #btnDelPsScript { background: ${customColors.border} !important; color: ${customColors.text} !important; border-color: ${customColors.border} !important; }
            button.btn:not(.primary):not(.danger):not(.success):hover { background: ${customColors.panel} !important; filter: brightness(1.2); }
            button#btnRunPsScript { background: ${customColors.border} !important; color: ${customColors.text} !important; border: none !important; outline: none !important; }
            button#btnRunPsScript:hover { filter: brightness(1.2); }
            button#btnAddPsScript, button#btnDelPsScript { background: ${customColors.bg} !important; color: ${customColors.text} !important; border: 1px solid ${customColors.border} !important; outline: none !important; }
        `;
        document.head.appendChild(style);
        localStorage.setItem('comfyui-theme', 'custom');
                    if (window.__prefsFlush) window.__prefsFlush(['comfyui-theme', 'comfyui-custom-theme']);

        // 手动设置 PS 脚本按钮样式
        var btnRun = document.getElementById('btnRunPsScript');
        if (btnRun) {
            btnRun.style.background = customColors.border;
            btnRun.style.color = customColors.text;
            btnRun.style.border = 'none';
            btnRun.style.outline = 'none';
        }
        var btnAdd = document.getElementById('btnAddPsScript');
        if (btnAdd) {
            btnAdd.style.background = customColors.bg;
            btnAdd.style.color = customColors.text;
            btnAdd.style.border = '1px solid ' + customColors.border;
            btnAdd.style.outline = 'none';
        }
        var btnDel = document.getElementById('btnDelPsScript');
        if (btnDel) {
            btnDel.style.background = customColors.bg;
            btnDel.style.color = customColors.text;
            btnDel.style.border = '1px solid ' + customColors.border;
            btnDel.style.outline = 'none';
        }

        // 更新所有已生成的参考图/参考视频缩略图的颜色
        document.querySelectorAll('.ref-thumb, .vref-thumb').forEach(function(el) {
            el.style.border = '1px solid ' + currentThemeColors.border;
            el.style.background = currentThemeColors.bg;
            var svg = el.querySelector('svg');
            if (svg) svg.setAttribute('fill', currentThemeColors.textDim);
        });
        refreshThemeBgStyle();
    }

    // 加载保存的自定义颜色
    var CUSTOM_COLOR_FIELDS = [
        ['customBg', 'customBgHex'],
        ['customPanel', 'customPanelHex'],
        ['customBorder', 'customBorderHex'],
        ['customText', 'customTextHex'],
        ['customTextDim', 'customTextDimHex']
    ];
    function syncCustomColorHexes() {
        CUSTOM_COLOR_FIELDS.forEach(function (pair) {
            var c = $(pair[0]), h = $(pair[1]);
            if (c && h) h.value = String(c.value || '').toUpperCase();
        });
    }
    var savedCustom = localStorage.getItem('comfyui-custom-theme');
    if (savedCustom) {
        try {
            var custom = JSON.parse(savedCustom);
            $('customBg').value = custom.bg;
            $('customPanel').value = custom.panel;
            $('customBorder').value = custom.border;
            $('customText').value = custom.text;
            $('customTextDim').value = custom.textDim;
        } catch (e) {}
    }
    syncCustomColorHexes();

    // 自定义颜色输入事件（色块选择器与十六进制输入框双向同步）
    (function initCustomColorInputs() {
        CUSTOM_COLOR_FIELDS.forEach(function (pair) {
            var c = $(pair[0]), h = $(pair[1]);
            if (!c) return;
            function onPickerChange() {
                if (h) h.value = String(c.value || '').toUpperCase();
                applyCustomTheme();
            }
            c.oninput = onPickerChange;
            c.onchange = onPickerChange;
            bindHexColorInput(h, c, applyCustomTheme);
        });
    })();

    // ---------- 主题图像背景（作用于面板颜色区域，支持 GIF 动图） ----------
    var themeBgDataUrl = '';
    var THEME_BG_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'];
    function themeBgMimeOf(ext) {
        ext = String(ext || '').toLowerCase();
        if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
        if (ext === 'gif') return 'image/gif';
        if (ext === 'webp') return 'image/webp';
        if (ext === 'bmp') return 'image/bmp';
        if (ext === 'svg') return 'image/svg+xml';
        return 'image/png';
    }
    function themeHexToRgb(hex) {
        var h = String(hex || '').trim().replace('#', '');
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        var n = parseInt(h, 16);
        if (h.length !== 6 || isNaN(n)) return { r: 40, g: 40, b: 51 };
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }
    function refreshThemeBgStyle() {
        var old = document.getElementById('theme-bg-style');
        if (!themeBgDataUrl) {
            if (old) old.remove();
            document.body.classList.remove('theme-bg-on');
            return;
        }
        document.body.classList.add('theme-bg-on');
        var rgb = themeHexToRgb(currentThemeColors && currentThemeColors.panel);
        var tint = 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', 0.45)';
        var css = ''
            + 'body.theme-bg-on .top-patch,\n'
            + 'body.theme-bg-on .config-card,\n'
            + 'body.theme-bg-on .footer {\n'
            + '  background-image: linear-gradient(' + tint + ', ' + tint + '), url("' + themeBgDataUrl + '") !important;\n'
            + '  background-size: cover !important;\n'
            + '  background-position: center center !important;\n'
            + '  background-repeat: no-repeat !important;\n'
            + '}\n'
            + 'body.theme-bg-on .footer .status {\n'
            + '  background: transparent !important;\n'
            + '  border-color: transparent !important;\n'
            + '}\n';
        var style = old || document.createElement('style');
        style.id = 'theme-bg-style';
        style.textContent = css;
        if (!old) document.head.appendChild(style);
    }
    function setThemeBgUi(label) {
        var prev = $('themeBgPreview'), nameEl = $('themeBgName');
        if (!prev || !nameEl) return;
        if (themeBgDataUrl) {
            prev.src = themeBgDataUrl;
            prev.style.display = 'block';
            nameEl.textContent = label || '已设置';
            nameEl.title = label || '已设置';
        } else {
            prev.removeAttribute('src');
            prev.style.display = 'none';
            nameEl.textContent = '未设置';
            nameEl.title = '';
        }
    }
    function applyThemeBgDataUrl(dataUrl, label) {
        themeBgDataUrl = dataUrl || '';
        setThemeBgUi(label);
        refreshThemeBgStyle();
    }
    // 选择面板图像背景
    $('btnPickThemeBg').onclick = async function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        try {
            var file = '';
            try { file = await psCmd('pick_theme_bg'); } catch (err0) {
                if (String(err0).indexOf('已取消') >= 0) return;
                file = '';
            }
            // 旧版 host/script.jsx 尚未加载 pick_theme_bg 时返回 'undefined'，回退用头像选择框（同样支持 GIF）
            if (!file || file === 'undefined' || file === 'null') {
                file = '';
                try { file = await psCmd('pick_avatar'); } catch (err1) {
                    if (String(err1).indexOf('已取消') >= 0) return;
                    throw err1;
                }
            }
            if (!file || file === 'undefined' || file === 'null') return;
            file = String(file);
            var ext = (file.split('.').pop() || 'png').toLowerCase();
            if (THEME_BG_EXTS.indexOf(ext) < 0) {
                log('✗ 不支持的背景图格式：' + ext + '（支持 PNG / JPG / WebP / GIF / BMP / SVG）', 'err');
                return;
            }
            var b64 = window.PS.fsReadB64(file);
            if (!b64) { log('✗ 读取背景图失败：' + file, 'err'); return; }
            var mime = themeBgMimeOf(ext);
            var dataUrl = 'data:' + mime + ';base64,' + b64;
            var fname = file.split(/[\\/]/).pop() || ('背景图.' + ext);
            var saved = false;
            var store = window.__profileStore;
            var d = store ? store.dir() : '';
            if (d && window.PS.fsWriteB64(d + '/theme-bg.' + ext, b64)) {
                THEME_BG_EXTS.forEach(function (x) {
                    if (x !== ext) window.PS.fsRemove(d + '/theme-bg.' + x);
                });
                store.write({ themeBgFile: 'theme-bg.' + ext, themeBgMime: mime, themeBgName: fname });
                saved = true;
            }
            if (saved) {
                try { localStorage.removeItem('comfyui-theme-bg-data'); } catch (e0) {}
            } else {
                try { localStorage.setItem('comfyui-theme-bg-data', dataUrl); } catch (e1) {}
                log('⚠ 背景图无法写入磁盘，暂存当前会话（大图/GIF 重启后可能丢失）', 'warn');
            }
            applyThemeBgDataUrl(dataUrl, fname);
            log('→ 图像背景已更新（' + (ext === 'gif' ? 'GIF 动图' : ext.toUpperCase()) + '）：' + fname, 'info');
        } catch (e) {
            if (String(e).indexOf('已取消') >= 0) return;
            log('选择背景图失败: ' + (e && e.message ? e.message : e), 'err');
        }
    };
    // 清除面板图像背景
    $('btnClearThemeBg').onclick = function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        if (!themeBgDataUrl) return;
        try {
            var store = window.__profileStore;
            var d = store ? store.dir() : '';
            if (d) THEME_BG_EXTS.forEach(function (x) { window.PS.fsRemove(d + '/theme-bg.' + x); });
            if (store) store.write({ themeBgFile: '', themeBgMime: '', themeBgName: '' });
        } catch (err) {}
        try { localStorage.removeItem('comfyui-theme-bg-data'); } catch (err2) {}
        applyThemeBgDataUrl('', '');
        log('→ 已清除图像背景', 'info');
    };
    // 启动时恢复面板图像背景（磁盘文件优先，其次扫描同目录同名文件，最后 localStorage 兜底）
    (function initThemeBg() {
        function applyBgFile(dir, fname, mime, name) {
            if (!fname) return false;
            var b64 = window.PS.fsReadB64(dir + '/' + fname);
            if (!b64) return false;
            var ext = String(fname).split('.').pop().toLowerCase();
            applyThemeBgDataUrl('data:' + (mime || themeBgMimeOf(ext)) + ';base64,' + b64, name || fname);
            return true;
        }
        try {
            var store = window.__profileStore;
            if (store) {
                var dir = store.dir();
                var prof = store.read() || {};
                if (prof.themeBgFile && applyBgFile(dir, prof.themeBgFile, prof.themeBgMime, prof.themeBgName)) return;
                // 背景文件缺失兜底：扫描数据目录中其它 theme-bg.* 文件并修复 profile.json
                var foundExt = '';
                if (dir && window.PS.fsAvailable && window.PS.fsAvailable()) {
                    for (var ti = 0; ti < THEME_BG_EXTS.length; ti++) {
                        var cand = 'theme-bg.' + THEME_BG_EXTS[ti];
                        if (cand === prof.themeBgFile) continue;
                        if (window.PS.fsReadB64(dir + '/' + cand)) { foundExt = THEME_BG_EXTS[ti]; break; }
                    }
                }
                if (foundExt) {
                    var foundName = 'theme-bg.' + foundExt;
                    if (applyBgFile(dir, foundName, themeBgMimeOf(foundExt), prof.themeBgName || foundName)) {
                        store.write({ themeBgFile: foundName, themeBgMime: themeBgMimeOf(foundExt), themeBgName: prof.themeBgName || foundName });
                        log('→ 图像背景文件缺失，已自动找回：' + foundName, 'info');
                        return;
                    }
                }
            }
        } catch (e) {}
        try {
            var fb = localStorage.getItem('comfyui-theme-bg-data');
            if (fb && /^data:image\//i.test(fb)) {
                applyThemeBgDataUrl(fb, '背景图');
                // 尝试把 localStorage 兜底图写回磁盘，避免以后清理缓存丢失
                try {
                    var store2 = window.__profileStore;
                    var d2 = store2 ? store2.dir() : '';
                    var m = /^data:image\/([a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(fb);
                    if (d2 && m) {
                        var me = m[1].toLowerCase();
                        var extMap = { 'jpeg': 'jpg', 'svg+xml': 'svg' };
                        var ext2 = extMap[me] || me.replace(/[^a-z0-9]/g, '');
                        if (THEME_BG_EXTS.indexOf(ext2) >= 0 && window.PS.fsWriteB64(d2 + '/theme-bg.' + ext2, m[2])) {
                            THEME_BG_EXTS.forEach(function (x) {
                                if (x !== ext2) window.PS.fsRemove(d2 + '/theme-bg.' + x);
                            });
                            store2.write({ themeBgFile: 'theme-bg.' + ext2, themeBgMime: 'image/' + me, themeBgName: '背景图' });
                            try { localStorage.removeItem('comfyui-theme-bg-data'); } catch (eRem) {}
                            log('→ 已从本地缓存恢复图像背景到磁盘', 'info');
                        }
                    }
                } catch (eRestore) {}
            }
        } catch (e2) {}
    })();

    // ---------- 锁定按钮颜色（激活按钮 / 选中选项高亮色） ----------
    function paintLockedButton(btn, active) {
        if (!btn) return;
        if (active) {
            btn.style.setProperty('background', lockColor(), 'important');
            btn.style.setProperty('color', '#ffffff', 'important');
            btn.style.setProperty('border-color', lockColor(), 'important');
        } else {
            btn.style.removeProperty('background');
            btn.style.removeProperty('color');
            btn.style.removeProperty('border-color');
        }
    }
    function refreshLockColorButtons() {
        ['btnImgResizeDefault', 'btnLiveImgResizeDefault', 'btnBatchResizeDefault'].forEach(function (id) {
            var b = $(id);
            if (b) paintLockedButton(b, b.getAttribute('data-locked') === '1');
        });
        ['btnImgResizeLock', 'btnBatchResizeLock', 'btnLiveImgResizeLock'].forEach(function (id) {
            var b = $(id);
            if (b) paintLockedButton(b, b.getAttribute('data-on') === '1');
        });
        var mergeBtn = $('btnToggleMerge');
        if (mergeBtn) paintLockedButton(mergeBtn, mergeBtn.getAttribute('data-merge') === '1');
        var batchBtn = $('btnBatch');
        if (batchBtn) {
            if (batchBtn.getAttribute('data-on') === '1') {
                paintLockedButton(batchBtn, true);
            } else {
                batchBtn.style.setProperty('background', '#2e9e5b', 'important');
                batchBtn.style.setProperty('color', '#ffffff', 'important');
                batchBtn.style.setProperty('border-color', '#2e9e5b', 'important');
            }
        }
        var logBtn = $('btnToggleLog');
        if (logBtn) paintLockedButton(logBtn, logBtn.getAttribute('data-log-visible') === '0');
        try {
            if (typeof window.__updateCpuTempButton === 'function') window.__updateCpuTempButton();
        } catch (e7) {}
    }
    function applyLockColor(color, persist, skipHexSync) {
        lockColorCurrent = normalizeLockColor(color) || LOCK_COLOR_DEFAULT;
        refreshLockColorVars();
        var inp = $('lockColorInput'), hexEl = $('lockColorHex');
        if (inp) inp.value = lockColorCurrent;
        if (hexEl && !skipHexSync) hexEl.value = lockColorCurrent.toUpperCase();
        if (persist) {
            try {
                localStorage.setItem(LOCK_COLOR_KEY, lockColorCurrent);
                if (window.__prefsFlush) window.__prefsFlush([LOCK_COLOR_KEY]);
            } catch (e) {}
        }
        refreshLockColorButtons();
    }
    (function initLockColorPicker() {
        var inp = $('lockColorInput'), hexEl = $('lockColorHex');
        if (inp) {
            inp.value = lockColor();
            inp.oninput = function () { applyLockColor(this.value, true); };
            inp.onchange = function () { applyLockColor(this.value, true); };
        }
        if (hexEl) hexEl.value = lockColor().toUpperCase();
        bindHexColorInput(hexEl, inp, function () {
            if (inp) applyLockColor(inp.value, true, true);
        });
    })();

    // ---------- 字体选择功能 ----------
    // 只按需读取字体文件的表头与 name 表，解析出真正的 font-family 名称（而不是文件名）
    function readBufferAt(fs, fd, pos, len) {
        if (len <= 0) return Buffer.alloc(0);
        var buf = Buffer.alloc(len);
        var read = 0;
        try { read = fs.readSync(fd, buf, 0, len, pos); } catch (e) { return Buffer.alloc(0); }
        return read > 0 ? buf.slice(0, read) : Buffer.alloc(0);
    }
    function parseSfntFamilies(fs, fd, baseOffset) {
        var hdr = readBufferAt(fs, fd, baseOffset, 12);
        if (hdr.length < 12) return [];
        var numTables = hdr.readUInt16BE(4);
        if (!numTables || numTables > 100) return [];
        var recs = readBufferAt(fs, fd, baseOffset + 12, numTables * 16);
        var nameOffset = -1, nameLength = 0;
        for (var i = 0; i + 16 <= recs.length; i += 16) {
            if (recs.toString('ascii', i, i + 4) === 'name') {
                nameOffset = recs.readUInt32BE(i + 8);
                nameLength = recs.readUInt32BE(i + 12);
                break;
            }
        }
        if (nameOffset < 0 || !nameLength) return [];
        var data = readBufferAt(fs, fd, nameOffset, Math.min(nameLength, 1048576));
        if (data.length < 6) return [];
        var count = data.readUInt16BE(2);
        var strOffset = data.readUInt16BE(4);
        var bestFam = '', bestFamScore = -1;
        var bestTypo = '', bestTypoScore = -1;
        for (var j = 0; j < count; j++) {
            var p = 6 + j * 12;
            if (p + 12 > data.length) break;
            var platform = data.readUInt16BE(p);
            var encoding = data.readUInt16BE(p + 2);
            var language = data.readUInt16BE(p + 4);
            var nameId = data.readUInt16BE(p + 6);
            var len = data.readUInt16BE(p + 8);
            var off = data.readUInt16BE(p + 10);
            if (nameId !== 1 && nameId !== 16) continue;
            var start = strOffset + off;
            if (start + len > data.length || len <= 0) continue;
            var raw = data.slice(start, start + len);
            var s = '';
            if (platform === 3 && (encoding === 0 || encoding === 1 || encoding === 10)) {
                var swapped = Buffer.from(raw);
                for (var k = 0; k + 1 < swapped.length; k += 2) {
                    var tmp = swapped[k];
                    swapped[k] = swapped[k + 1];
                    swapped[k + 1] = tmp;
                }
                s = swapped.toString('utf16le');
            } else if (platform === 1 && encoding === 0) {
                s = raw.toString('latin1');
            } else {
                continue;
            }
            s = String(s).replace(/\0/g, '').trim();
            if (!s) continue;
            var score = 0;
            if (platform === 3) score = (language === 0x0409) ? 100 : (Math.floor(language / 256) === 4 ? 80 : 10);
            else score = 5;
            if (nameId === 16) {
                if (score > bestTypoScore) { bestTypo = s; bestTypoScore = score; }
            } else if (score > bestFamScore) {
                bestFam = s; bestFamScore = score;
            }
        }
        var fam = bestTypo || bestFam;
        return fam ? [fam] : [];
    }
    function getSystemFonts() {
        var result = { families: [], legacyMap: {} };
        try {
            if (typeof require === 'undefined') return result;
            var fs = require('fs');
            var localAppData = (typeof process !== 'undefined' && process.env) ? (process.env.LOCALAPPDATA || '') : '';
            var dirs = ['C:/Windows/Fonts/', (localAppData ? localAppData + '/Microsoft/Windows/Fonts/' : '')];
            var familyMap = {};
            var legacyMap = {};
            dirs.forEach(function (dir) {
                if (!dir) return;
                var files;
                try { files = fs.readdirSync(dir); } catch (e) { return; }
                files.forEach(function (f) {
                    if (!/\.(ttf|otf|ttc)$/i.test(f)) return;
                    var full = dir.replace(/\/+$/, '') + '/' + f;
                    var fd = -1;
                    try {
                        fd = fs.openSync(full, 'r');
                        var head = readBufferAt(fs, fd, 0, 12);
                        if (head.length < 12) return;
                        var offsets = [];
                        if (head.toString('ascii', 0, 4) === 'ttcf') {
                            var num = head.readUInt32BE(8);
                            if (num > 0 && num <= 64) {
                                var offBuf = readBufferAt(fs, fd, 12, num * 4);
                                for (var i = 0; i + 4 <= offBuf.length; i += 4) offsets.push(offBuf.readUInt32BE(i));
                            }
                        } else {
                            offsets.push(0);
                        }
                        var fams = [];
                        offsets.forEach(function (off) { fams = fams.concat(parseSfntFamilies(fs, fd, off)); });
                        var seen = {};
                        var primary = '';
                        fams.forEach(function (name) {
                            if (!name) return;
                            var key = name.toLowerCase();
                            if (seen[key]) return;
                            seen[key] = true;
                            if (!primary) primary = name;
                            if (!familyMap[key]) familyMap[key] = name;
                        });
                        var stem = f.replace(/\.(ttf|otf|ttc)$/i, '').toLowerCase();
                        if (primary && !legacyMap[stem]) legacyMap[stem] = primary;
                    } catch (e) {} finally {
                        if (fd >= 0) { try { fs.closeSync(fd); } catch (e) {} }
                    }
                });
            });
            result.families = Object.keys(familyMap).map(function (k) { return familyMap[k]; }).sort(function (a, b) { return a.localeCompare(b); });
            result.legacyMap = legacyMap;
        } catch (e) {
            console.log('获取系统字体失败:', e);
        }
        return result;
    }

    function applyFont(fontName) {
        var style = document.getElementById('font-style');
        if (!style) {
            style = document.createElement('style');
            style.id = 'font-style';
            document.head.appendChild(style);
        }
        if (fontName && fontName !== 'default') {
            var safeName = String(fontName).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
            style.textContent = '* { font-family: "' + safeName + '", sans-serif !important; }';
        } else {
            style.textContent = '';
        }
    }

    // 加载系统字体到下拉框
    (function initFonts() {
        var fontInfo = getSystemFonts();
        var fonts = fontInfo.families || [];
        var select = $('fontSelect');
        // 清空原有选项
        select.innerHTML = '';

        // 中文字体名称映射
        var chineseFontNames = {
            'Microsoft YaHei': '微软雅黑',
            'Microsoft YaHei UI': '微软雅黑 UI',
            'SimSun': '宋体',
            'SimSun-ExtB': '宋体 ExtB',
            'SimHei': '黑体',
            'KaiTi': '楷体',
            'KaiTi_GB2312': '楷体 GB2312',
            'FangSong': '仿宋',
            'FangSong_GB2312': '仿宋 GB2312',
            'Microsoft JhengHei': '微软正黑',
            'Microsoft JhengHei UI': '微软正黑 UI',
            'PingFang SC': '苹方（简中）',
            'PingFang TC': '苹方（繁中）',
            'PingFang HK': '苹方（香港）',
            'Noto Sans CJK SC': 'Noto 无衬线（简中）',
            'Noto Sans CJK TC': 'Noto 无衬线（繁中）',
            'Noto Serif CJK SC': 'Noto 衬线（简中）',
            'DengXian': '等线',
            'DengXian Light': '等线 细体',
            'Dengb': '等线 粗体',
            'Dengl': '等线 细体',
            'STSong': '华文宋体',
            'STKaiti': '华文楷体',
            'STFangsong': '华文仿宋',
            'STHeiti': '华文黑体',
            'STZhongsong': '华文中宋',
            'FZShuTi': '方正舒体',
            'FZYaoti': '方正姚体',
            'LiSu': '隶书',
            'YouYuan': '幼圆',
            'HuaWenXinWei': '华文新魏',
            'HuaWenCaiYun': '华文彩云',
            'HuaWenHupo': '华文琥珀',
            'MS Gothic': 'MS 哥特体（日）',
            'MS Mincho': 'MS 明朝体（日）',
            'Malgun Gothic': '맑은 고딕（韩）',
            'Gulim': '굴림（韩）',
            'Batang': '바탕（韩）'
        };

        var installedLookup = {};
        fonts.forEach(function (f) { installedLookup[f.toLowerCase()] = f; });
        function findInstalled(name) { return installedLookup[String(name).toLowerCase()] || null; }
        var chineseFontNamesLower = {};
        Object.keys(chineseFontNames).forEach(function (k) { chineseFontNamesLower[k.toLowerCase()] = chineseFontNames[k]; });
        function chineseDisplayName(f) { return chineseFontNames[f] || chineseFontNamesLower[String(f).toLowerCase()] || f; }

        // 默认字体
        var defaultOpt = document.createElement('option');
        defaultOpt.value = 'default';
        defaultOpt.textContent = '默认字体';
        select.appendChild(defaultOpt);

        // 中文字体分组
        var chineseGroup = document.createElement('optgroup');
        chineseGroup.label = '中文字体';
        select.appendChild(chineseGroup);

        // 中文字体关键词
        var chineseKeywords = ['msyh', 'simsun', 'simhei', 'simkai', 'simfang', 'msjh', 'pingfang', 'noto sans cjk', 'noto sans sc', 'noto serif sc', 'deng', 'fangsong', 'kaiti', 'song', 'hei', 'kai', 'fang', 'yuan', 'lishu', 'yahei', 'jhenghei', 'ms gothic', 'ms pgothic', 'ms ui gothic', 'yu gothic', 'mincho', 'mingliu', 'stsong', 'stkaiti', 'stfangsong', 'sthei', 'stcaiyun', 'sthupo', 'stliti', 'stxinwei', 'stxihei', 'stxingkai', 'hannotate', 'hansei', 'malgun', 'gulim', 'dotum', 'batang', 'fzshu', 'fzyao', 'youyuan', 'huawen', 'alibaba', 'puhuiti', 'dream han', 'han serif', 'han sans', 'harmonyos sans sc', 'harmonyos sans tc', 'oppo sans', 'lxgw', 'wenquanyi'];
        function isChineseFont(f) {
            var lower = String(f).toLowerCase();
            return chineseKeywords.some(function (ck) { return lower.indexOf(ck) >= 0; });
        }

        // 常用中文字体（仅列出本机真实安装的字体，避免选中后回退到默认字体）
        var commonChinese = ['Microsoft YaHei', 'SimSun', 'SimHei', 'KaiTi', 'FangSong', 'Microsoft JhengHei', 'PingFang SC', 'Noto Sans CJK SC'];
        var addedChinese = {};
        commonChinese.forEach(function (f) {
            var actual = findInstalled(f);
            if (!actual) return;
            var key = actual.toLowerCase();
            if (addedChinese[key]) return;
            addedChinese[key] = true;
            var opt = document.createElement('option');
            opt.value = actual;
            opt.textContent = chineseDisplayName(actual);
            chineseGroup.appendChild(opt);
        });

        // 系统中文字体
        fonts.forEach(function (f) {
            var key = f.toLowerCase();
            if (isChineseFont(f) && !addedChinese[key]) {
                addedChinese[key] = true;
                var opt = document.createElement('option');
                opt.value = f;
                opt.textContent = chineseDisplayName(f);
                chineseGroup.appendChild(opt);
            }
        });

        // 英文字体分组
        var englishGroup = document.createElement('optgroup');
        englishGroup.label = '英文字体';
        select.appendChild(englishGroup);

        // 常用英文字体（仅列出本机真实安装的字体）
        var commonEnglish = ['Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Verdana', 'Georgia', 'Tahoma', 'Trebuchet MS', 'Segoe UI'];
        var addedEnglish = {};
        commonEnglish.forEach(function (f) {
            var actual = findInstalled(f);
            if (!actual) return;
            var key = actual.toLowerCase();
            if (addedEnglish[key]) return;
            addedEnglish[key] = true;
            var opt = document.createElement('option');
            opt.value = actual;
            opt.textContent = actual;
            englishGroup.appendChild(opt);
        });

        // 系统英文字体
        fonts.forEach(function (f) {
            var key = f.toLowerCase();
            if (!isChineseFont(f) && !addedEnglish[key]) {
                addedEnglish[key] = true;
                var opt = document.createElement('option');
                opt.value = f;
                opt.textContent = f;
                englishGroup.appendChild(opt);
            }
        });

        // 恢复保存的字体：兼容旧版本保存的文件名（如 msyh、segoeui）并迁移为真实字体名
        var savedFont = localStorage.getItem('comfyui-font') || 'default';
        function hasFontOption(v) {
            return Array.prototype.some.call(select.options, function (o) { return o.value === v; });
        }
        if (savedFont !== 'default' && !hasFontOption(savedFont)) {
            var legacyMap = fontInfo.legacyMap || {};
            var mapped = legacyMap[String(savedFont).toLowerCase()];
            if (mapped && hasFontOption(mapped)) {
                savedFont = mapped;
            } else {
                savedFont = 'default';
            }
            try {
                localStorage.setItem('comfyui-font', savedFont);
                if (window.__prefsFlush) window.__prefsFlush(['comfyui-font']);
            } catch (e) {}
        }
        select.value = savedFont;
        applyFont(savedFont);
    })();

    // 字体选择事件
    $('fontSelect').onchange = function () {
        localStorage.setItem('comfyui-font', this.value);
        if (window.__prefsFlush) window.__prefsFlush(['comfyui-font']);
        applyFont(this.value);
    };

    // ---------- PS 脚本 ----------
    function loadPsScripts() {
        var select = $('psScriptSelect');
        if (!select) return;
        var extPath = window.PS.extensionPath().replace(/^\//, '');
        var scriptDir = extPath + 'ps-scripts/';
        select.innerHTML = '<option value="">请选择脚本…</option>';
        try {
            if (window.PS.fsAvailable() && typeof require !== 'undefined') {
                var fs = require('fs');
                if (fs.existsSync(scriptDir)) {
                    function walk(dir, groupName) {
                        var entries = fs.readdirSync(dir, { withFileTypes: true });
                        var group = null;
                        if (groupName) {
                            group = document.createElement('optgroup');
                            group.label = groupName;
                            select.appendChild(group);
                        }
                        entries.forEach(function (entry) {
                            var fullPath = dir + entry.name;
                            if (entry.isDirectory()) {
                                walk(fullPath + '/', entry.name);
                            } else if (/\.jsx$/i.test(entry.name)) {
                                var relPath = dir.replace(scriptDir, '') + entry.name;
                                var name = entry.name.replace(/\.jsx$/i, '');
                                var opt = document.createElement('option');
                                opt.value = relPath;
                                opt.textContent = name;
                                (group || select).appendChild(opt);
                            }
                        });
                    }
                    walk(scriptDir, null);
                }
            }
        } catch (e) {
            console.log('读取 PS 脚本失败:', e);
        }
    }
    loadPsScripts();

    // 执行 PS 脚本
    function runPsScript() {
        var select = $('psScriptSelect');
        var filename = select.value;
        if (!filename) {
            log('→ 请先选择脚本', 'info');
            return;
        }
        var extPath = window.PS.extensionPath().replace(/^\//, '');
        var scriptDir = extPath + 'ps-scripts/';
        var scriptPath = scriptDir + filename;
        log('→ 执行 PS 脚本: ' + filename.replace(/\.jsx$/i, ''), 'info');
        try {
            var content = window.PS.fsReadText(scriptPath);
            if (content) {
                window.PS.evalScript(content, function (res) {
                    if (res && res.indexOf('__error__') === 0) {
                        log('✗ 脚本执行失败: ' + res, 'err');
                    } else {
                        log('✓ 脚本执行完成', 'ok');
                    }
                });
            } else {
                log('✗ 无法读取脚本文件', 'err');
            }
        } catch (e) {
            log('✗ 脚本执行失败: ' + (e.message || e), 'err');
        }
    }

    // PS 脚本选择事件（仅切换，不自动执行）
    $('psScriptSelect').onchange = function () {
        localStorage.setItem('comfyui-ps-script', this.value);
    };

    // 执行脚本按钮
    $('btnRunPsScript').onclick = runPsScript;

    // 恢复上次选择的脚本
    (function restorePsScript() {
        var saved = localStorage.getItem('comfyui-ps-script');
        if (saved) {
            $('psScriptSelect').value = saved;
        }
    })();

    // 添加本地脚本（+按钮）
    $('btnAddPsScript').onclick = function () {
        try {
            var input = document.createElement('input');
            input.type = 'file';
            input.accept = '.jsx';
            input.onchange = function () {
                if (!input.files || !input.files.length) { isPickingFile = false; return; }
                var file = input.files[0];
                var reader = new FileReader();
                reader.onload = function (e) {
                    var content = e.target.result;
                    var extPath = window.PS.extensionPath().replace(/^\//, '');
                    var scriptDir = extPath + 'ps-scripts/';
                    var scriptPath = scriptDir + file.name;
                    try {
                        if (window.PS.fsAvailable() && typeof require !== 'undefined') {
                            var fs = require('fs');
                            if (!fs.existsSync(scriptDir)) fs.mkdirSync(scriptDir, { recursive: true });
                            fs.writeFileSync(scriptPath, content, 'utf8');
                            // 重新加载脚本列表（递归读取所有子文件夹）
                            loadPsScripts();
                            log('✓ 已添加脚本: ' + file.name.replace(/\.jsx$/i, ''), 'ok');
                            // 默认选择新添加的脚本
                            $('psScriptSelect').value = file.name;
                        }
                    } catch (err) {
                        log('✗ 添加脚本失败: ' + (err.message || err), 'err');
                    }
                };
                reader.readAsText(file);
            };
            isPickingFile = true;
            input.click();
        } catch (e) {
            log('✗ 打开文件选择失败: ' + (e.message || e), 'err');
        }
    };

    // 删除当前脚本（-按钮）
    $('btnDelPsScript').onclick = function () {
        var select = $('psScriptSelect');
        var filename = select.value;
        if (!filename) {
            log('→ 请先选择要删除的脚本', 'info');
            return;
        }
        var extPath = window.PS.extensionPath().replace(/^\//, '');
        var scriptDir = extPath + 'ps-scripts/';
        var scriptPath = scriptDir + filename;
        try {
            if (window.PS.fsAvailable() && typeof require !== 'undefined') {
                var fs = require('fs');
                if (fs.existsSync(scriptPath)) {
                    fs.unlinkSync(scriptPath);
                    // 重新加载脚本列表（递归读取所有子文件夹）
                    loadPsScripts();
                    log('✓ 已删除脚本: ' + filename.replace(/\.jsx$/i, ''), 'ok');
                }
            }
        } catch (e) {
            log('✗ 删除脚本失败: ' + (e.message || e), 'err');
        }
    };

    // 实时绘画工作流下拉框切换：记住当前工作流的提示词，再恢复目标工作流的提示词
    $('livepaintWfSel').onchange = function () {
        if (this.value) {
            var prev = state.livePromptWf;
            if (prev) {
                state.livePromptByWf = state.livePromptByWf || {};
                state.livePromptByWf[prev] = $('livepaintPrompt').value;
            }
            localStorage.setItem('comfyui-livepaint-wf', this.value);
            selectWorkflow(this.value, 'livepaint');
            if (state.ctx) syncLivePrompt(state.ctx, window.Graph2API.primarySave(state.ctx), this.value);
        }
    };

    // ---------- 通用 API 接口 ----------
    (function () {
        var apiImgs = []; // [{type: 'layer'|'selection'|'file'|'video', src: b64或文件路径, name: '...'}]
        var apiPlatforms = []; // [{id, name, url, key, model, type}]
        var API_BACKUP_FILE = 'api-configs.json';

        // API 配置独立备份：写入 %APPDATA%\comfyui-ps-panel\api-configs.json
        // 与 localStorage、prefs.json 双重隔离，插件更新/清理缓存/偏好文件损坏时可恢复
        function apiBackupPath() {
            try {
                if (window.PS && typeof window.PS.dataDir === 'function') {
                    return String(window.PS.dataDir()).replace(/[\/]+$/, '') + '/' + API_BACKUP_FILE;
                }
            } catch (e) {}
            return '';
        }
        function collectApiSettings(s) {
            var out = {};
            if (!s || typeof s !== 'object') return out;
            Object.keys(s).forEach(function (k) {
                if (k === 'apiPlatforms' || k === 'lastApiPlatform' || k.indexOf('api') === 0 || k.indexOf('modelList_') === 0) {
                    out[k] = s[k];
                }
            });
            return out;
        }
        function writeApiBackup() {
            try {
                var p = apiBackupPath();
                if (!p) return false;
                var s = {};
                try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) {}
                var payload = { version: 1, updatedAt: Date.now(), settings: collectApiSettings(s) };
                var txt = JSON.stringify(payload, null, 2);
                try {
                    var fs = require('fs');
                    var tmp = p + '.tmp';
                    fs.writeFileSync(tmp, txt, 'utf8');
                    try { fs.renameSync(tmp, p); }
                    catch (eRename) {
                        try { fs.unlinkSync(p); } catch (eUnlink) {}
                        fs.renameSync(tmp, p);
                    }
                    return true;
                } catch (eNode) {
                    if (window.PS && typeof window.PS.fsWriteText === 'function') return !!window.PS.fsWriteText(p, txt);
                }
            } catch (e) {}
            return false;
        }
        function readApiBackup() {
            try {
                var p = apiBackupPath();
                if (!p) return null;
                var txt = '';
                if (window.PS && typeof window.PS.fsReadText === 'function') txt = window.PS.fsReadText(p);
                if (!txt) {
                    try { txt = require('fs').readFileSync(p, 'utf8'); } catch (e1) {}
                }
                if (!txt) return null;
                var obj = JSON.parse(txt);
                if (obj && obj.settings && typeof obj.settings === 'object') return obj.settings;
            } catch (e) {}
            return null;
        }
        function flushApiPrefs() {
            try { if (window.__prefsFlush) window.__prefsFlush([SETTINGS_KEY]); } catch (e) {}
            writeApiBackup();
        }
        function persistApiSettings(s) {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(s || {}));
            flushApiPrefs();
        }
        window.__apiBackupSync = writeApiBackup;

        // 默认平台
        var defaultPlatforms = [
            { id: 'dashscope', name: '阿里通义万相', url: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/image-generation/generation', key: '', model: 'wan2.6-image', type: 'dashscope' },
            { id: 'openai', name: 'OpenAI / DALL·E', url: 'https://api.openai.com/v1/images/generations', key: '', model: 'dall-e-3', type: 'openai' },
            { id: 'gemini', name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-preview-image-generation:generateContent', key: '', model: 'gemini-2.0-flash-preview-image-generation', type: 'gemini' }
        ];

        // 加载平台列表
        function loadPlatforms() {
            var s = {};
            try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) {}
            // 独立备份优先恢复 API 配置
            var backup = readApiBackup();
            var restoredFromBackup = false;
            if (backup) {
                var hadLocalApi = Array.isArray(s.apiPlatforms) && s.apiPlatforms.length > 0;
                Object.keys(backup).forEach(function (k) { s[k] = backup[k]; });
                restoredFromBackup = !hadLocalApi &&
                    Array.isArray(backup.apiPlatforms) && backup.apiPlatforms.length > 0 &&
                    backup.apiPlatforms.some(function (p) { return p && (p.key || p.url); });
                try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (eStore) {}
            }
            apiPlatforms = Array.isArray(s.apiPlatforms) ? s.apiPlatforms : defaultPlatforms;
            // 兼容清理旧版本保存的心宝平台
            var beforeFilter = apiPlatforms.length;
            apiPlatforms = apiPlatforms.filter(function(p) { return p.id !== 'xinbao'; });
            if (apiPlatforms.length !== beforeFilter) savePlatforms();
            else if (!backup) writeApiBackup();
            if (restoredFromBackup) {
                log('✓ 已从磁盘备份恢复 API 接口配置', 'ok');
                flushApiPrefs();
            }
            renderPlatformList();
            // 恢复上次选择的平台，或自动选中第一个
            try {
                if (s.lastApiPlatform && apiPlatforms.find(function(p) { return p.id === s.lastApiPlatform; })) {
                    $('apiPlatform').value = s.lastApiPlatform;
                } else if (apiPlatforms.length > 0) {
                    $('apiPlatform').value = apiPlatforms[0].id;
                }
                $('apiPlatform').dataset.oldValue = $('apiPlatform').value;
                loadPlatformToForm($('apiPlatform').value);
            } catch (e) {}
        }

        // 渲染平台下拉列表
        function renderPlatformList() {
            var sel = $('apiPlatform');
            var current = sel.value;
            sel.innerHTML = '<option value="">-- 选择平台 --</option>';
            apiPlatforms.forEach(function (p) {
                var opt = document.createElement('option');
                opt.value = p.id;
                opt.textContent = p.name;
                sel.appendChild(opt);
            });
            if (current) sel.value = current;
        }

        // 保存平台列表
        function savePlatforms() {
            try {
                var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                s.apiPlatforms = apiPlatforms;
                persistApiSettings(s);
            } catch (e) {}
        }
        window.__apiSyncCurrentForm = function () {
            try {
                var id = $('apiPlatform') ? $('apiPlatform').value : '';
                if (!id) return;
                saveFormToPlatform(id);
                savePlatforms();
            } catch (e) {}
        };

        // 加载选中平台的配置到表单
        function loadPlatformToForm(id) {
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (!p) return;
            $('apiName').value = p.name;
            $('apiUrl').value = p.url;
            $('apiKey').value = p.key;
            // 恢复之前保存的模型列表
            try {
                var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                var savedModels = s['modelList_' + id] || [];
                if (savedModels.length > 0) {
                    var sel = $('apiModel');
                    sel.innerHTML = '<option value="">-- 选择模型 --</option>';
                    savedModels.forEach(function(m) {
                        var opt = document.createElement('option');
                        opt.value = m;
                        opt.textContent = m;
                        sel.appendChild(opt);
                    });
                }
            } catch (e) {}
            // 恢复模型：先检查下拉框中是否有这个选项
            if (p.model) {
                var has = [].slice.call($('apiModel').options).some(function(o) { return o.value === p.model; });
                if (!has) {
                    // 添加新选项（标记为手动输入）
                    var opt = document.createElement('option');
                    opt.value = p.model;
                    opt.textContent = p.model;
                    opt.dataset.manual = 'true';
                    $('apiModel').appendChild(opt);
                }
                $('apiModel').value = p.model;
            }
            // 加载平台专属的尺寸设置
            if (p.width) $('apiWidth').value = p.width;
            if (p.height) $('apiHeight').value = p.height;
            if (p.count) $('apiCount').value = p.count;
            // 更新额度状态显示
            updateQuotaStatus(p);
        }

        // 更新额度状态显示
        function updateQuotaStatus(p) {
            var statusEl = $('apiQuotaStatus');
            if (!statusEl) return;
            if (!p.key) {
                statusEl.textContent = '未配置Key';
                statusEl.style.color = '#e06c6c';
            } else if (!p.url) {
                statusEl.textContent = '未配置地址';
                statusEl.style.color = '#e06c6c';
            } else {
                statusEl.textContent = '已配置';
                statusEl.style.color = '#6cc06c';
            }
        }

        // 从表单保存到平台
        function saveFormToPlatform(id) {
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (!p) return;
            p.name = $('apiName').value.trim() || p.name;
            p.url = $('apiUrl').value.trim();
            p.key = $('apiKey').value.trim();
            p.model = $('apiModel').value;
            // 保存平台专属的尺寸设置
            p.width = parseInt($('apiWidth').value) || 1024;
            p.height = parseInt($('apiHeight').value) || 1024;
            p.count = parseInt($('apiCount').value) || 1;
        }

        // 平台切换
        $('apiPlatform').onchange = function () {
            var oldId = this.dataset.oldValue || '';
            // 先把当前表单保存到旧平台
            if (oldId && oldId !== this.value) {
                saveFormToPlatform(oldId);
                savePlatforms();
            }
            // 然后加载新平台
            loadPlatformToForm(this.value);
            // 记录当前选择
            this.dataset.oldValue = this.value;
            // 保存上次选择的平台
            try {
                var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                s.lastApiPlatform = this.value;
                persistApiSettings(s);
            } catch (e) {}
        };

        // 添加新平台
        $('btnApiAdd').onclick = function () {
            var newId = 'custom_' + Date.now();
            var newPlatform = {
                id: newId,
                name: '新平台',
                url: '',
                key: '',
                model: '',
                type: 'openai'
            };
            // 先保存旧平台的表单
            var oldId = $('apiPlatform').value;
            if (oldId) saveFormToPlatform(oldId);
            apiPlatforms.push(newPlatform);
            renderPlatformList();
            $('apiPlatform').value = newId;
            $('apiPlatform').dataset.oldValue = newId;
            loadPlatformToForm(newId);
            savePlatforms();
            // 保存上次选择
            try {
                var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                s.lastApiPlatform = newId;
                persistApiSettings(s);
            } catch (e) {}
            log('→ 已添加新平台', 'info');
        };

        // 删除平台
        $('btnApiDel').onclick = function () {
            var id = $('apiPlatform').value;
            if (!id) { log('✗ 请先选择要删除的平台', 'err'); return; }
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (!p) return;
            if (!window.confirm('确定要删除平台「' + p.name + '」吗？')) return;
            apiPlatforms = apiPlatforms.filter(function (x) { return x.id !== id; });
            renderPlatformList();
            $('apiPlatform').value = '';
            $('apiName').value = '';
            $('apiUrl').value = '';
            $('apiKey').value = '';
            $('apiModel').innerHTML = '<option value="">-- 选择模型 --</option>';
            savePlatforms();
            log('→ 已删除平台', 'info');
        };

        // 保存配置
        $('btnApiSave').onclick = function () {
            var id = $('apiPlatform').value;
            if (!id) { log('✗ 请先选择平台', 'err'); return; }
            saveFormToPlatform(id);
            savePlatforms();
            // 重新渲染列表，更新平台名称
            renderPlatformList();
            $('apiPlatform').value = id;
            // 更新额度状态显示
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (p) updateQuotaStatus(p);
            log('✓ 平台配置已保存', 'ok');
        };

        // 加载可用模型列表
        $('btnApiLoadModels').onclick = async function () {
            var id = $('apiPlatform').value;
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (!p) { log('✗ 请先选择平台', 'err'); return; }
            var apiKey = p.key || $('apiKey').value.trim();
            if (!apiKey) { log('✗ 请先输入 API Key', 'err'); return; }
            log('→ 加载可用模型列表…', 'info');
            try {
                var url = '';
                var headers = {};
                if (p.type === 'dashscope') {
                    url = 'https://dashscope.aliyuncs.com/api/v1/models';
                    headers = { 'Authorization': 'Bearer ' + apiKey };
                } else if (p.type === 'gemini') {
                    url = 'https://generativelanguage.googleapis.com/v1beta/models?key=' + apiKey;
                } else {
                    // openai 兼容格式
                    var baseUrl = p.url.replace(/\/v\d+\/.*/, '');
                    url = baseUrl + '/models';
                    headers = { 'Authorization': 'Bearer ' + apiKey };
                }

                log('→ 请求: ' + url.substring(0, 60) + '...', 'info');
                var resp = await fetch(url, { headers: headers });
                if (!resp.ok) {
                    var errText = await resp.text();
                    log('✗ 加载失败: HTTP ' + resp.status + ' - ' + errText.substring(0, 100), 'err');
                    return;
                }
                var result = await resp.json();
                var models = [];
                if (p.type === 'gemini') {
                    models = (result.models || []).filter(function(m) {
                        return m.supportedGenerationMethods && m.supportedGenerationMethods.indexOf('generateContent') >= 0;
                    }).map(function(m) { return m.name.replace('models/', ''); });
                } else {
                    models = (result.data || []).map(function(m) { return m.id; });
                }
                // 过滤图像相关模型
                var imageModels = models.filter(function(m) {
                    return /image|dall|wan|stable|sd|flux|imagen|flash|t2i|text-to-image|image-gen/i.test(m);
                });
                if (imageModels.length === 0) imageModels = models.slice(0, 20);
                var sel = $('apiModel');
                sel.innerHTML = '<option value="">-- 选择模型 --</option>';
                imageModels.forEach(function(m) {
                    var opt = document.createElement('option');
                    opt.value = m;
                    opt.textContent = m;
                    sel.appendChild(opt);
                });
                // 持久化保存模型列表
                try {
                    var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
                    s['modelList_' + id] = imageModels;
                    persistApiSettings(s);
                } catch (e) {}
                // 如果当前有手动输入的模型，恢复它
                if ($('apiModelManual').value) {
                    sel.value = $('apiModelManual').value;
                }
                log('✓ 已加载 ' + imageModels.length + ' 个可用模型', 'ok');
            } catch (e) {
                log('✗ 加载模型列表失败: ' + (e.message || e), 'err');
            }
        };

        // 手动输入模型
        $('btnApiModelEdit').onclick = function () {
            var manual = $('apiModelManual');
            if (manual.style.display === 'none') {
                // 显示手动输入框
                manual.style.display = '';
                manual.value = $('apiModel').value;
                manual.focus();
            } else {
                // 隐藏手动输入框，把值应用到下拉框
                var val = manual.value.trim();
                if (val) {
                    // 检查下拉框中是否有这个选项
                    var has = [].slice.call($('apiModel').options).some(function(o) { return o.value === val; });
                    if (!has) {
                        // 添加新选项（标记为手动输入）
                        var opt = document.createElement('option');
                        opt.value = val;
                        opt.textContent = val;
                        opt.dataset.manual = 'true';
                        $('apiModel').appendChild(opt);
                    }
                    $('apiModel').value = val;
                }
                manual.style.display = 'none';
            }
        };

        // 清除模型（只删除手动输入的选项）
        $('btnApiModelClear').onclick = function () {
            // 删除所有手动输入的选项
            var options = $('apiModel').options;
            for (var i = options.length - 1; i >= 0; i--) {
                if (options[i].dataset.manual === 'true') {
                    $('apiModel').remove(i);
                }
            }
            // 清空当前选择
            $('apiModel').value = '';
            $('apiModelManual').value = '';
            $('apiModelManual').style.display = 'none';
            log('→ 已清除手动输入的模型', 'info');
        };

        // 查询额度
        $('btnApiQuota').onclick = async function () {
            var id = $('apiPlatform').value;
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (!p) { log('✗ 请先选择平台', 'err'); return; }
            var apiKey = p.key || $('apiKey').value.trim();
            if (!apiKey) { log('✗ 请先输入 API Key', 'err'); return; }

            var quotaEl = $('apiQuotaInfo');
            quotaEl.style.display = '';
            quotaEl.innerHTML = '⏳ 正在查询额度…';

            try {
                var quotaText = '';
                if (p.type === 'gemini') {
                    // Gemini 额度查询
                    quotaText = 'Gemini API 免费额度：每天有限额，具体请查看 Google AI Studio\n';
                    quotaText += '🔗 https://aistudio.google.com/app/apikey';
                } else if (p.type === 'dashscope') {
                    // 阿里通义额度查询
                    quotaText = '阿里通义万相：免费额度有限，具体请查看阿里云控制台\n';
                    quotaText += '🔗 https://dashscope.console.aliyun.com/';
                } else if (p.type === 'openai' || p.url.indexOf('siliconflow') >= 0) {
                    // OpenAI 兼容格式（SiliconFlow 等）
                    var baseUrl = p.url.replace(/\/v\d+\/.*/, '');
                    var resp = await fetch(baseUrl + '/v1/user/info', {
                        headers: { 'Authorization': 'Bearer ' + apiKey }
                    });
                    if (resp.ok) {
                        var result = await resp.json();
                        if (result.data) {
                            quotaText = '💰 账户余额: ' + (result.data.balance || '未知') + '\n';
                            quotaText += '💳 总额度: ' + (result.data.total_balance || '未知');
                        } else {
                            quotaText = '✅ API 连接正常，但该平台不支持在线查询额度';
                        }
                    } else {
                        quotaText = '⚠️ 该平台不支持在线查询额度，请登录官网查看';
                    }
                } else {
                    quotaText = '⚠️ 该平台暂不支持自动查询额度，请登录官网查看';
                }
                quotaEl.innerHTML = quotaText.replace(/\n/g, '<br>');
                log('✓ 额度查询完成', 'ok');
            } catch (e) {
                quotaEl.innerHTML = '✗ 查询失败: ' + (e.message || e);
                log('✗ 额度查询失败: ' + (e.message || e), 'err');
            }
        };

        // 测试连接
        $('btnApiPing').onclick = async function () {
            var id = $('apiPlatform').value;
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (!p) { log('✗ 请先选择平台', 'err'); return; }
            var apiKey = p.key || $('apiKey').value.trim();
            var url = p.url || $('apiUrl').value.trim();
            if (!apiKey || !url) { log('✗ 请填写 API 地址和 Key', 'err'); return; }
            log('→ 测试 API 连接…', 'info');
            try {
                var resp = await fetch(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + apiKey,
                        'x-goog-api-key': apiKey
                    },
                    body: '{}'
                });
                if (resp.ok) {
                    log('✓ API 连接正常（HTTP ' + resp.status + '）', 'ok');
                } else if (resp.status === 401 || resp.status === 403) {
                    log('⚠ API 可达，但认证失败（HTTP ' + resp.status + '）', 'info');
                } else if (resp.status === 404) {
                    log('⚠ API 地址可能不正确（HTTP 404），但服务器已连接', 'info');
                } else if (resp.status === 400 || resp.status === 422) {
                    log('✓ API 连接正常（HTTP ' + resp.status + '，参数错误但服务可达）', 'ok');
                } else {
                    log('⚠ API 返回: HTTP ' + resp.status, 'info');
                }
            } catch (e) {
                log('✗ API 连接失败: ' + (e.message || e), 'err');
            }
        };

        // 渲染参考图缩略图
        function renderApiThumbs() {
            var container = $('apiImgThumbs');
            container.innerHTML = '';
            apiImgs.forEach(function (img, idx) {
                var div = document.createElement('div');
                div.style.cssText = 'position:relative;width:60px;height:60px;';
                var thumb = document.createElement('img');
                thumb.className = 'ref-thumb';
                thumb.style.background = currentThemeColors.bg;
                thumb.style.border = '1px solid ' + currentThemeColors.border;
                thumb.src = img.src.startsWith('data:') ? img.src : ('file:///' + img.src.replace(/\\/g, '/'));
                var del = document.createElement('span');
                del.textContent = '×';
                del.style.cssText = 'position:absolute;top:-4px;right:-4px;width:16px;height:16px;background:#555;color:#fff;border-radius:50%;font-size:12px;display:flex;align-items:center;justify-content:center;cursor:pointer;';
                del.onclick = function () {
                    apiImgs.splice(idx, 1);
                    renderApiThumbs();
                };
                div.appendChild(thumb);
                div.appendChild(del);
                container.appendChild(div);
            });
        }

        // 从活动图层捕获
        $('btnApiActiveLayer').onclick = async function () {
            try {
                var tempPath = await psCmd('temp');
                var outFile = tempPath + '/api_active_' + Date.now() + '.png';
                var ret = await psCmd('capture', 'active_layer', outFile);
                // ret 格式: "saved 路径|x=...|y=...|w=...|h=..."
                var filePath = ret.split('|')[0].replace(/^saved\s+/, '');
                if (filePath) {
                    var b64 = window.PS.fsReadB64(filePath);
                    if (b64) {
                        apiImgs.push({ type: 'layer', src: 'data:image/png;base64,' + b64, name: '活动图层' });
                        renderApiThumbs();
                        log('→ 已添加活动图层为参考图', 'info');
                    }
                }
            } catch (e) { log('捕获失败: ' + (e && e.message ? e.message : e), 'err'); }
        };

        // 从当前选区捕获
        $('btnApiSelection').onclick = async function () {
            try {
                var tempPath = await psCmd('temp');
                var outFile = tempPath + '/api_selection_' + Date.now() + '.png';
                var ret = await psCmd('capture', 'selected_area', outFile);
                var filePath = ret.split('|')[0].replace(/^saved\s+/, '');
                if (filePath) {
                    var b64 = window.PS.fsReadB64(filePath);
                    if (b64) {
                        apiImgs.push({ type: 'selection', src: 'data:image/png;base64,' + b64, name: '当前选区' });
                        renderApiThumbs();
                        log('→ 已添加当前选区为参考图', 'info');
                    }
                }
            } catch (e) { log('捕获选区失败: ' + (e && e.message ? e.message : e), 'err'); }
        };

        // 选择本地图片
        $('btnApiPickImg').onclick = async function () {
            try {
                var file = await psCmd('pick_file');
                if (file) {
                    var b64 = window.PS.fsReadB64(file);
                    if (b64) {
                        apiImgs.push({ type: 'file', src: 'data:image/png;base64,' + b64, name: file.split(/[\\/]/).pop() });
                        renderApiThumbs();
                        log('→ 已添加本地图片: ' + file.split(/[\\/]/).pop(), 'info');
                    }
                }
            } catch (e) { log('选择图片失败: ' + (e && e.message ? e.message : e), 'err'); }
        };

        // 启动生成
        var origRun = $('btnRun').onclick;
        $('btnRun').onclick = async function () {
            var activeTab = activeTabName();
            if (activeTab !== 'api') {
                if (origRun) origRun.call(this);
                return;
            }
            await apiGenerate();
        };

        async function apiGenerate() {
            state.apiAbortController = null;
            var id = $('apiPlatform').value;
            var p = apiPlatforms.find(function (x) { return x.id === id; });
            if (!p) { log('✗ 请先选择平台', 'err'); setProgress(0); setStatus('失败：未选择 API 平台'); return; }
            // 保存当前表单到平台
            saveFormToPlatform(id);

            var url = p.url;
            var apiKey = p.key;
            var model = p.model;
            var prompt = $('apiPrompt').value.trim();
            var negative = $('apiNegative').value.trim();
            var width = parseInt($('apiWidth').value) || 1024;
            var height = parseInt($('apiHeight').value) || 1024;
            var count = parseInt($('apiCount').value) || 1;

            if (!url || !apiKey) { log('✗ 请填写 API 地址和 Key', 'err'); setProgress(0); setStatus('失败：未填写 API 地址或 Key'); return; }
            if (!prompt) { log('✗ 请输入提示词', 'err'); setProgress(0); setStatus('失败：未填写提示词'); return; }

            // 自动取图
            var autoCapture = $('apiAutoCapture') ? $('apiAutoCapture').value : 'active_layer';
            if (autoCapture !== 'none') {
                try {
                    log('→ 自动取图（' + (autoCapture === 'active_layer' ? '活动图层' : '当前选区') + '）…', 'info');
                    var tempPath = await psCmd('temp');
                    var outFile = tempPath + '/api_auto_capture_' + Date.now() + '.jpg';
                    await psCmd('capture', autoCapture, outFile);
                    var b64 = window.PS.fsReadB64(outFile);
                    if (b64) {
                        apiImgs = [{ src: 'data:image/png;base64,' + b64, type: 'image' }];
                        log('✓ 自动取图完成', 'ok');
                    }
                } catch (e) {
                    log('⚠ 自动取图失败: ' + (e.message || e), 'err');
                }
            } else {
                apiImgs = [];
                log('→ 不取图', 'info');
            }

            setBusy(true);
            setStatus('API 生成中…');
            setProgress(5);
            log('→ 启动 API 生成（平台: ' + p.name + '）', 'info');

            try {
                var body, headers, finalUrl = url;

                if (p.type === 'dashscope') {
                    var content = [{ text: prompt }];
                    // 添加所有参考图（只添加图片类型，跳过视频）
                    apiImgs.forEach(function (img) {
                        if (img.type === 'video') return; // 视频暂不支持
                        if (img.src.startsWith('data:image/')) {
                            content.push({ image: img.src });
                        }
                    });
                    body = {
                        model: model,
                        input: { messages: [{ role: 'user', content: content }] },
                        parameters: { size: width + '*' + height, n: count }
                    };
                    if (negative) body.parameters.negative_prompt = negative;
                    headers = {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + apiKey,
                        'X-DashScope-Async': 'enable'
                    };
                } else if (p.type === 'gemini') {
                    finalUrl = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'key=' + apiKey;
                    body = {
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: {
                            responseModalities: ['TEXT', 'IMAGE']
                        }
                    };
                    headers = { 'Content-Type': 'application/json' };
                } else {
                    body = {
                        model: model,
                        prompt: prompt,
                        n: count,
                        size: width + 'x' + height
                    };
                    if (negative) body.negative_prompt = negative;
                    headers = {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + apiKey
                    };
                }

                log('→ 提交生成请求…', 'info');
                setProgress(15);
                // 创建 AbortController 支持取消请求
                state.apiAbortController = new AbortController();
                var resp = await fetch(finalUrl, {
                    method: 'POST',
                    headers: headers,
                    body: JSON.stringify(body),
                    signal: state.apiAbortController.signal
                });

                var respText = await resp.text();
                var result = null;
                try {
                    result = JSON.parse(respText);
                } catch (e) {
                    // API 返回非 JSON 格式，显示原始响应
                    log('✗ API 返回非 JSON 格式（HTTP ' + resp.status + '）: ' + respText.substring(0, 200), 'err');
                    setProgress(0);
                    setStatus('失败：API 返回异常');
                    return;
                }
                // 检查 API 返回的错误码
                if (result.code && result.code !== 200 && result.code !== 0) {
                    var errMsg = result.message || '未知错误';
                    // 常见错误翻译
                    if (/balance.*insufficient|insufficient.*balance/i.test(errMsg)) {
                        errMsg = '账户余额不足，请充值后再试';
                    } else if (/unauthorized|invalid.*key|api.*key/i.test(errMsg)) {
                        errMsg = 'API Key 无效或未授权';
                    } else if (/not.*found|404/i.test(errMsg)) {
                        errMsg = 'API 地址不存在，请检查接口地址';
                    } else if (/rate.*limit|too.*many.*requests/i.test(errMsg)) {
                        errMsg = '请求过于频繁，请稍后再试';
                    } else if (/model.*not.*found|model.*not.*support/i.test(errMsg)) {
                        errMsg = '模型不存在或不支持';
                    }
                    log('✗ API 错误: ' + errMsg, 'err');
                    setProgress(0);
                    setStatus('失败：' + briefFailureReason(errMsg, 'API 错误', { api: true }));
                    return;
                }
                if (result.error) throw new Error(result.error.message || 'API 错误');

                var taskId = result.output && result.output.task_id;
                if (taskId) {
                    log('✓ 任务已提交（ID: ' + taskId + '）', 'ok');
                    setProgress(30);
                    var start = Date.now();
                    while (Date.now() - start < 120000) {
                        await new Promise(function(r) { setTimeout(r, 2000); });
                        setProgress(Math.min(90, 30 + (Date.now() - start) / 1200));
                        var taskResp = await fetch(url.replace('/generation', '/tasks/' + taskId), {
                            headers: { 'Authorization': 'Bearer ' + apiKey },
                            signal: state.apiAbortController.signal
                        });
                        var taskResult = await taskResp.json();
                        var status = taskResult.output && taskResult.output.task_status;
                        log('→ 任务状态: ' + status, 'info');
                        if (status === 'SUCCEEDED') {
                            var imgUrl = taskResult.output.results && taskResult.output.results[0] && taskResult.output.results[0].url;
                            await downloadAndPlace(imgUrl);
                            return;
                        } else if (status === 'FAILED') {
                            throw new Error(taskResult.output.message || '生成失败');
                        }
                    }
                    throw new Error('超时');
                } else if (p.type === 'gemini') {
                    var parts = result.candidates && result.candidates[0] && result.candidates[0].content && result.candidates[0].content.parts;
                    if (parts) {
                        for (var i = 0; i < parts.length; i++) {
                            if (parts[i].inlineData) {
                                var b64 = parts[i].inlineData.data;
                                var tempPath = await psCmd('temp');
                                var outFile = tempPath + '/gemini_output_' + Date.now() + '.png';
                                window.PS.fsWriteB64(outFile, b64);
                                var importMode = $('apiImportMode').value || 'new_document';
                                await psCmd('import', outFile, importMode);
                                log('✓ 已置入 Photoshop（' + importMode + '）', 'ok');
                                setProgress(100);
                                setStatus('完成');
                                state.apiAbortController = null;
                                return;
                            }
                        }
                    }
                    throw new Error('未获取到生成图片');
                } else {
                    // 通用 OpenAI 格式解析
                    log('→ 解析返回结果…', 'info');
                    log('→ 返回数据: ' + JSON.stringify(result).substring(0, 300), 'info');
                    var imgUrl = result.data && result.data[0] && (result.data[0].url || result.data[0].b64_json);
                    if (imgUrl && imgUrl.startsWith('http')) {
                        await downloadAndPlace(imgUrl);
                    } else if (result.output && result.output.url) {
                        await downloadAndPlace(result.output.url);
                    } else if (result.images && result.images[0]) {
                        // 兼容某些平台直接返回 images 数组
                        if (result.images[0].url) {
                            await downloadAndPlace(result.images[0].url);
                        } else if (result.images[0].b64_json) {
                            var b64 = result.images[0].b64_json;
                            var tempPath = await psCmd('temp');
                            var outFile = tempPath + '/api_output_' + Date.now() + '.png';
                            window.PS.fsWriteB64(outFile, b64);
                            var importMode = $('apiImportMode').value || 'new_document';
                            await psCmd('import', outFile, importMode);
                            log('✓ 已置入 Photoshop（' + importMode + '）', 'ok');
                            setProgress(100);
                            $('progressWrap').classList.remove('animate');
                            syncProgressFx(false);
                            setStatus('完成');
                            state.apiAbortController = null;
                            return;
                        }
                    } else {
                        throw new Error('未获取到生成图片，返回格式不匹配');
                    }
                }
            } catch (e) {
                if (e.name === 'AbortError') {
                    log('→ 已取消 API 生成', 'info');
                    setStatus('已取消');
                } else {
                    log('✗ 生成失败: ' + (e.message || e), 'err');
                    setStatus('失败：' + briefFailureReason(e, '生成失败', { api: true }));
                }
                setProgress(0);
                state.apiAbortController = null;
            } finally {
                setBusy(false);
            }
        }

        async function downloadAndPlace(imgUrl) {
            if (!imgUrl) throw new Error('图片 URL 为空');
            log('✓ 生成完成，下载图片…', 'ok');
            setProgress(95);
            var imgResp = await fetch(imgUrl);
            var blob = await imgResp.blob();
            var reader = new FileReader();
            var b64data = await new Promise(function(resolve) {
                reader.onloadend = function() { resolve(reader.result.split(',')[1]); };
                reader.readAsDataURL(blob);
            });
            var tempPath = await psCmd('temp');
            var outFile = tempPath + '/api_output_' + Date.now() + '.png';
            window.PS.fsWriteB64(outFile, b64data);
            // 使用用户选择的回写方式
            var importMode = $('apiImportMode').value || 'new_document';
            await psCmd('import', outFile, importMode);
            log('✓ 已置入 Photoshop（' + importMode + '）', 'ok');
            setProgress(100);
            $('progressWrap').classList.remove('animate');
            syncProgressFx(false);
            setStatus('完成');
            state.apiAbortController = null;
        }

        // 初始化
        loadPlatforms();
    })();

    // ---------- 硬件监控 ----------
    (function () {
        var os = require('os');
        var fs = require('fs');
        var path = require('path');
        var http = require('http');
        var { exec } = require('child_process');
        var spawn = require('child_process').spawn;
        var spawnSync = require('child_process').spawnSync;
        var CIRC = 97.4; // 2πr, r=15.5
        function setRing(el, pct) {
            if (!el) return;
            el.style.strokeDashoffset = CIRC * (1 - Math.max(0, Math.min(100, pct)) / 100);
        }
        // 温度圆环配色：25° 绿色 → 55° 橙色 → 85° 红色（超出范围按端点色）
        function tempRingColor(temp) {
            var t = Math.max(25, Math.min(85, temp));
            var stops = [
                { deg: 25, hsl: [122, 50, 49] },   // 绿色
                { deg: 55, hsl: [36, 50, 50] },    // 橙色
                { deg: 85, hsl: [4, 50, 58] }      // 红色
            ];
            var a = stops[0], b = stops[1];
            if (t > stops[1].deg) { a = stops[1]; b = stops[2]; }
            var ratio = (t - a.deg) / (b.deg - a.deg);
            var hsl = a.hsl.map(function (c, i) { return Math.round(c + (b.hsl[i] - c) * ratio); });
            return 'hsl(' + hsl[0] + ',' + hsl[1] + '%,' + hsl[2] + '%)';
        }
        var lastCpu = os.cpus().map(c => c.times);
        function cpuUsage() {
            var now = os.cpus().map(c => c.times);
            var totalDiff = 0, idleDiff = 0;
            now.forEach((c, i) => {
                var l = lastCpu[i];
                totalDiff += (c.user + c.nice + c.sys + c.idle + c.irq) - (l.user + l.nice + l.sys + l.idle + l.irq);
                idleDiff += c.idle - l.idle;
            });
            lastCpu = now;
            return totalDiff > 0 ? Math.round((1 - idleDiff / totalDiff) * 100) : 0;
        }
        function updateRam() {
            var total = os.totalmem(), free = os.freemem();
            var pct = Math.round((1 - free / total) * 100);
            setRing($('monRam'), pct);
            $('monRamTxt').textContent = pct + '%';
        }
        function updateGpu() {
            exec('nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,memory.used,memory.total --format=csv,noheader,nounits', { timeout: 3000 }, function (err, stdout) {
                if (err) return;
                var parts = stdout.trim().split(',');
                if (parts.length >= 4) {
                    var util = parseInt(parts[0].trim());
                    var temp = parseInt(parts[1].trim());
                    var memUsed = parseInt(parts[2].trim());
                    var memTotal = parseInt(parts[3].trim());
                    var vram = memTotal > 0 ? Math.round(memUsed / memTotal * 100) : 0;
                    if (!isNaN(util)) { setRing($('monGpu'), util); $('monGpuTxt').textContent = util + '%'; }
                    if (!isNaN(temp)) {
                        $('monGpuTemp').textContent = temp + '°';
                        var tempRing = $('monGpuTempRing');
                        if (tempRing) tempRing.style.setProperty('stroke', tempRingColor(temp), 'important');
                    }
                    if (!isNaN(vram)) { setRing($('monVram'), vram); $('monVramTxt').textContent = vram + '%'; }
                }
            });
        }

        // ---------- CPU 温度监测（可选组件：按需下载 LibreHardwareMonitor，默认不安装） ----------
        var CPU_TEMP_KEY = 'comfyui-cpu-temp-enabled';
        var CPU_SENSOR_TASK = 'ComfyUIPSPanelCpuSensor';
        var CPU_SENSOR_VERSION = '0.9.6';
        var CPU_TEMP_PORTS = [18085, 8085];
        var cpuTempEnabled = false;
        var cpuTempBusy = false;
        var cpuTempTimer = null;
        var cpuTempMiss = 0;
        var cpuTempStatusShown = false;
        var cpuPanelActive = true;
        var cpuLastTaskStartAt = 0;
        var cpuTaskUpgradeTried = false;
        var cpuHeartbeatTimer = null;
        var CPU_HEARTBEAT_MS = 800;
        var CPU_HEARTBEAT_STALE_MS = 4000;

        function cpuSensorRootDir() {
            var base = process.env.APPDATA || path.join((typeof os.homedir === 'function' ? os.homedir() : (process.env.USERPROFILE || '')), 'AppData', 'Roaming');
            return path.join(base, 'comfyui-ps-panel', 'cpu-sensor');
        }
        function lhmDir() { return path.join(cpuSensorRootDir(), 'LibreHardwareMonitor'); }
        function lhmExe() { return path.join(lhmDir(), 'LibreHardwareMonitor.exe'); }
        function lhmConfigPath() { return path.join(lhmDir(), 'LibreHardwareMonitor.config'); }
        function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
        function psQuote(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }
        function currentWindowsUser() {
            var name = '';
            try { name = (typeof os.userInfo === 'function' ? os.userInfo().username : process.env.USERNAME) || ''; } catch (e) { name = process.env.USERNAME || ''; }
            var domain = process.env.USERDOMAIN || '';
            return domain ? (domain + '\\' + name) : name;
        }

        function setCpuTempStatus(text, color) {
            var el = $('cpuTempStatus');
            if (!el) return;
            if (!text) { el.style.display = 'none'; el.textContent = ''; return; }
            el.style.display = 'block';
            el.textContent = text;
            el.style.setProperty('color', color || '#888', 'important');
        }
        function updateCpuTempButton() {
            var btn = $('btnCpuTemp');
            if (!btn) return;
            btn.disabled = !!cpuTempBusy;
            btn.style.opacity = cpuTempBusy ? '0.75' : '1';
            if (cpuTempBusy) {
                btn.textContent = cpuTempEnabled ? '正在停用…' : '正在启用…';
                return;
            }
            if (cpuTempEnabled) {
                btn.textContent = '停用';
                btn.title = '点击停用 CPU 温度监测并移除后台组件与启动任务';
                btn.style.setProperty('background', lockColor(), 'important');
                btn.style.setProperty('color', '#ffffff', 'important');
                btn.style.setProperty('border-color', lockColor(), 'important');
            } else {
                btn.textContent = '启用';
                btn.title = '按需启用 CPU 温度监测（需要管理员授权安装开源传感器组件）';
                btn.style.removeProperty('background');
                btn.style.removeProperty('color');
                btn.style.removeProperty('border-color');
            }
        }
        window.__updateCpuTempButton = updateCpuTempButton;
        function setCpuTempVisible(visible) {
            var wrap = $('monCpuTempWrap');
            if (wrap) wrap.style.display = visible ? 'flex' : 'none';
            var bar = document.querySelector('.monitor-bar');
            if (bar) bar.classList.toggle('has-cpu-temp', !!visible);
        }
        function applyCpuTemp(temp) {
            if (temp == null || isNaN(temp)) return;
            var v = Math.round(temp);
            var val = $('monCpuTemp');
            if (val) val.textContent = v + '°';
            var ring = $('monCpuTempRing');
            if (ring) ring.style.setProperty('stroke', tempRingColor(v), 'important');
        }
        function clearCpuTemp() {
            var val = $('monCpuTemp');
            if (val) val.textContent = '--°';
            var ring = $('monCpuTempRing');
            if (ring) ring.style.removeProperty('stroke');
        }
        function httpGetText(url, timeoutMs) {
            return new Promise(function (resolve, reject) {
                var req = http.get(url, function (res) {
                    if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
                    var chunks = [];
                    res.on('data', function (c) { chunks.push(c); });
                    res.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
                    res.on('error', reject);
                });
                req.setTimeout(timeoutMs || 1200, function () { req.destroy(new Error('timeout')); });
                req.on('error', reject);
            });
        }
        function parseCpuTempFromLhm(text) {
            var data;
            try { data = JSON.parse(text); } catch (e) { return null; }
            var items = [];
            function walk(node, inCpu, depth) {
                if (!node || typeof node !== 'object' || depth > 14) return;
                var hwId = String(node.HardwareId || '');
                if (/^\/(amdcpu|intelcpu|cpu)\b/i.test(hwId)) inCpu = true;
                if (inCpu) {
                    var isTemp = node.Type === 'Temperature' || /\/temperature\//i.test(String(node.SensorId || ''));
                    if (isTemp) {
                        var raw = String(node.RawValue != null && node.RawValue !== '' ? node.RawValue : (node.Value != null ? node.Value : ''));
                        var m = raw.match(/-?\d+(?:\.\d+)?/);
                        if (m) {
                            var v = parseFloat(m[0]);
                            if (!isNaN(v) && v > -20 && v < 150) items.push({ name: String(node.Text || ''), val: v });
                        }
                    }
                }
                if (node.Children && node.Children.length) {
                    for (var i = 0; i < node.Children.length; i++) walk(node.Children[i], inCpu, depth + 1);
                }
            }
            walk(data, false, 0);
            if (!items.length) return null;
            // 优先级：CPU Package / Tctl / Tdie / 平均或最高核心温度 / 任意核心温度
            var patterns = [/^(CPU\s+)?Package$/i, /Tctl/i, /Tdie/i, /Average|Max/i, /^Core/i, /^CPU/i];
            for (var p = 0; p < patterns.length; p++) {
                for (var j = 0; j < items.length; j++) {
                    if (patterns[p].test(items[j].name)) return items[j].val;
                }
            }
            return items[0].val;
        }
        async function probeCpuTemp() {
            var reachable = false;
            var reachablePort = 0;
            for (var i = 0; i < CPU_TEMP_PORTS.length; i++) {
                var port = CPU_TEMP_PORTS[i];
                try {
                    var txt = await httpGetText('http://127.0.0.1:' + port + '/data.json', 1200);
                    reachable = true;
                    reachablePort = port;
                    var t = parseCpuTempFromLhm(txt);
                    if (t != null) return { ok: true, temp: t, port: port, reachable: true };
                } catch (e) {}
            }
            return { ok: false, temp: null, port: reachablePort, reachable: reachable };
        }
        function cpuHeartbeatFile() { return path.join(cpuSensorRootDir(), 'panel-heartbeat.txt'); }
        function writeCpuHeartbeatValue(v) {
            try {
                var dir = cpuSensorRootDir();
                if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(cpuHeartbeatFile(), String(v), 'utf8');
            } catch (e) {}
        }
        function startCpuHeartbeat() {
            if (!cpuPanelActive) return;
            writeCpuHeartbeatValue(Date.now());
            if (cpuHeartbeatTimer) return;
            cpuHeartbeatTimer = setInterval(function () {
                if (!cpuPanelActive) return;
                writeCpuHeartbeatValue(Date.now());
            }, CPU_HEARTBEAT_MS);
        }
        function stopCpuHeartbeat(immediate) {
            if (cpuHeartbeatTimer) { clearInterval(cpuHeartbeatTimer); cpuHeartbeatTimer = null; }
            if (immediate) writeCpuHeartbeatValue(0);
        }
        function startCpuSensorTask() {
            cpuLastTaskStartAt = Date.now();
            startCpuHeartbeat();
            exec('schtasks /Run /TN "' + CPU_SENSOR_TASK + '"', { timeout: 5000, windowsHide: true }, function (err) {
                if (err) diag('cpu sensor run task err: ' + (err.message || err));
            });
        }
        function startCpuSensorOnOpen() {
            if (!cpuTempEnabled || !cpuPanelActive) return;
            startCpuHeartbeat();
            probeCpuTemp().then(function (r) {
                if (!cpuTempEnabled || !cpuPanelActive) return;
                if (r && r.ok) {
                    cpuTempMiss = 0;
                    applyCpuTemp(r.temp);
                    return;
                }
                if (!fs.existsSync(lhmExe())) return;
                // 插件打开时通过已注册的最高权限计划任务拉起传感器组件（无需再次 UAC）
                startCpuSensorTask();
            }).catch(function () {});
        }
        function stopCpuTempPolling() {
            if (cpuTempTimer) { clearInterval(cpuTempTimer); cpuTempTimer = null; }
        }
        function startCpuTempPolling() {
            stopCpuTempPolling();
            var tick = async function () {
                if (!cpuTempEnabled || !cpuPanelActive) return;
                var r = await probeCpuTemp();
                if (!cpuTempEnabled || !cpuPanelActive) return;
                if (r.ok) {
                    cpuTempMiss = 0;
                    applyCpuTemp(r.temp);
                    if (cpuTempStatusShown) { setCpuTempStatus('', null); cpuTempStatusShown = false; }
                } else {
                    clearCpuTemp();
                    cpuTempMiss++;
                    // 已注册的用户级计划任务在后台以最高权限启动，无需再次触发 UAC；连续失败时隔 8 秒重试一次
                    if (cpuTempMiss >= 2 && Date.now() - cpuLastTaskStartAt > 8000) {
                        startCpuSensorTask();
                    }
                    if (cpuTempMiss >= 4 && !cpuTempStatusShown) {
                        cpuTempStatusShown = true;
                        setCpuTempStatus('', null);
                        log(r.reachable
                            ? '⚠ CPU 温度监测：已连接传感器组件，但未读取到 CPU 温度；请在托盘打开 LibreHardwareMonitor 检查驱动/传感器设置。'
                            : '⚠ CPU 温度监测组件未运行；可关闭并重新打开插件面板重试，或在设置中停用后重新启用。', 'warn');
                    }
                }
            };
            tick();
            cpuTempTimer = setInterval(tick, 2000);
        }
        function setCpuTempEnabled(enabled, persist) {
            cpuTempEnabled = !!enabled;
            setCpuTempVisible(cpuTempEnabled);
            if (!cpuTempEnabled) {
                stopCpuTempPolling();
                stopCpuHeartbeat(true);
                clearCpuTemp();
                cpuTempMiss = 0;
                cpuTempStatusShown = false;
                setCpuTempStatus('', null);
            } else {
                cpuTempMiss = 0;
                cpuTempStatusShown = false;
                setCpuTempStatus('', null);
                startCpuHeartbeat();
                startCpuTempPolling();
            }
            if (persist) {
                try { localStorage.setItem(CPU_TEMP_KEY, enabled ? '1' : '0'); } catch (e) {}
                if (window.__prefsFlush) window.__prefsFlush([CPU_TEMP_KEY]);
            }
            updateCpuTempButton();
        }
        function removeDirRecursive(dir) {
            if (!fs.existsSync(dir)) return;
            var stat = fs.lstatSync(dir);
            if (!stat.isDirectory()) { fs.unlinkSync(dir); return; }
            var names = fs.readdirSync(dir);
            for (var i = 0; i < names.length; i++) removeDirRecursive(path.join(dir, names[i]));
            fs.rmdirSync(dir);
        }
        function cpuTempSources() {
            var base = 'https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/download/v' + CPU_SENSOR_VERSION + '/LibreHardwareMonitor.zip';
            return [
                { name: '国内镜像 gh-proxy.com', url: 'https://gh-proxy.com/' + base },
                { name: '国内镜像 ghfast.top', url: 'https://ghfast.top/' + base },
                { name: '国内镜像 ghproxy.net', url: 'https://ghproxy.net/' + base },
                { name: 'GitHub', url: base }
            ];
        }
        function writeLhmConfig() {
            var xml = [
                '<?xml version="1.0" encoding="utf-8"?>',
                '<configuration>',
                '  <appSettings>',
                '    <add key="runWebServerMenuItem" value="true" />',
                '    <add key="listenerIp" value="127.0.0.1" />',
                '    <add key="listenerPort" value="18085" />',
                '    <add key="startMinMenuItem" value="true" />',
                '    <add key="minTrayMenuItem" value="true" />',
                '    <add key="minCloseMenuItem" value="true" />',
                '    <add key="cpuMenuItem" value="true" />',
                '  </appSettings>',
                '</configuration>',
                ''
            ].join('\r\n');
            fs.writeFileSync(lhmConfigPath(), xml, 'utf8');
        }
        async function ensureCpuSensorInstalled(onStep) {
            var exe = lhmExe();
            if (fs.existsSync(exe) && fs.existsSync(path.join(lhmDir(), 'LibreHardwareMonitorLib.dll'))) {
                writeLhmConfig();
                return { dir: lhmDir(), downloaded: false };
            }
            var updater = window.PanelUpdater;
            if (!updater || typeof updater.download !== 'function' || typeof updater.extractZipFlat !== 'function' || typeof updater.writeEntries !== 'function') {
                throw new Error('更新模块未加载，无法下载 CPU 温度监测组件');
            }
            var sources = cpuTempSources();
            var errors = [];
            for (var i = 0; i < sources.length; i++) {
                var src = sources[i];
                if (onStep) onStep('正在下载 CPU 温度监测组件（' + src.name + '，约 6.3 MB）…');
                var buf;
                try { buf = await updater.download(src.url, 15000, 180000); }
                catch (e) { errors.push(src.name + '：' + (e && e.message ? e.message : e)); continue; }
                try {
                    var entries = updater.extractZipFlat(buf);
                    var hasExe = false;
                    for (var k = 0; k < entries.length; k++) {
                        if (entries[k].path === 'LibreHardwareMonitor.exe') { hasExe = true; break; }
                    }
                    if (!hasExe) throw new Error('压缩包内容不完整（缺少 LibreHardwareMonitor.exe）');
                    var targetDir = lhmDir();
                    var tmpDir = targetDir + '.tmp';
                    removeDirRecursive(tmpDir);
                    updater.writeEntries(tmpDir, entries);
                    if (fs.existsSync(targetDir)) removeDirRecursive(targetDir);
                    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
                    fs.renameSync(tmpDir, targetDir);
                    writeLhmConfig();
                    return { dir: targetDir, downloaded: true };
                } catch (e2) {
                    errors.push(src.name + '：' + (e2 && e2.message ? e2.message : e2));
                }
            }
            var err = new Error('网络状态不佳，请重试');
            err.details = errors;
            throw err;
        }
        function writeCpuScript(name, content) {
            var dir = cpuSensorRootDir();
            fs.mkdirSync(dir, { recursive: true });
            var file = path.join(dir, name);
            fs.writeFileSync(file, '\ufeff' + content, 'utf8');
            return file;
        }
        function writeCpuWrapperScript() {
            var lines = [
                'param(',
                '  [string]$ExePath = ' + psQuote(lhmExe()) + ',',
                '  [string]$HeartbeatFile = ' + psQuote(cpuHeartbeatFile()) + ',',
                '  [int]$StaleMs = ' + CPU_HEARTBEAT_STALE_MS,
                ')',
                '$ErrorActionPreference = "SilentlyContinue"',
                'function Test-HeartbeatFresh {',
                '  try {',
                '    $raw = [System.IO.File]::ReadAllText($HeartbeatFile)',
                '    [long]$stamp = 0',
                '    if (-not [long]::TryParse($raw.Trim(), [ref]$stamp)) { return $false }',
                '    if ($stamp -le 0) { return $false }',
                '    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()',
                '    return (($now - $stamp) -le $StaleMs)',
                '  } catch { return $false }',
                '}',
                '$dir = Split-Path -Parent $ExePath',
                'if (-not (Test-Path -LiteralPath $ExePath)) { exit 1 }',
                '$waitUntil = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 15000',
                'while (-not (Test-HeartbeatFresh) -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt $waitUntil) { Start-Sleep -Milliseconds 250 }',
                'if (-not (Test-HeartbeatFresh)) { exit 1 }',
                '$proc = Start-Process -FilePath $ExePath -WorkingDirectory $dir -PassThru',
                'if (-not $proc) { exit 1 }',
                'try {',
                '  while (-not $proc.HasExited) {',
                '    if (-not (Test-HeartbeatFresh)) {',
                '      Start-Sleep -Milliseconds 400',
                '      if (-not (Test-HeartbeatFresh)) { break }',
                '    }',
                '    Start-Sleep -Milliseconds 300',
                '  }',
                '} finally {',
                '  if ($proc -and -not $proc.HasExited) {',
                '    try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch {}',
                '  }',
                '  try {',
                '    Get-CimInstance Win32_Process -Filter "Name=\'LibreHardwareMonitor.exe\'" | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $ExePath) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
                '  } catch {}',
                '  Start-Sleep -Milliseconds 200',
                '}',
                'exit 0'
            ];
            return writeCpuScript('run-cpu-sensor.ps1', lines.join('\r\n'));
        }
        function runElevatedCpuScript(scriptPath) {
            return new Promise(function (resolve, reject) {
                var argLine = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + scriptPath.replace(/"/g, '\\"') + '"';
                var cmd = "$ErrorActionPreference='Stop'; try { $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList " + psQuote(argLine) + " -Wait -PassThru; exit $p.ExitCode } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
                var p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { windowsHide: true });
                var stderr = '';
                p.stderr.on('data', function (d) { stderr += d.toString(); });
                p.on('error', reject);
                p.on('close', function (code) {
                    if (code === 0) resolve({ ok: true, code: 0 });
                    else if (code === 2) resolve({ ok: false, code: 2, error: (stderr || '').trim() });
                    else reject(Object.assign(new Error((stderr || '管理员授权被取消或执行失败').trim()), { code: code }));
                });
            });
        }
        async function launchCpuSensorElevated() {
            var dir = lhmDir();
            var exe = lhmExe();
            var wrapper = writeCpuWrapperScript();
            startCpuHeartbeat();
            // 计划任务改为运行看门狗脚本：脚本拉起 LHM，并在插件心跳失效（面板关闭/隐藏）时自行结束 LHM
            var script = [
                "$ErrorActionPreference = 'Stop'",
                '$exe = ' + psQuote(exe),
                '$wd = ' + psQuote(dir),
                '$taskName = ' + psQuote(CPU_SENSOR_TASK),
                '$wrapper = ' + psQuote(wrapper),
                '$origUser = ' + psQuote(currentWindowsUser()),
                '$taskError = ""',
                '$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name',
                'if ($me -ieq $origUser) {',
                '  try {',
                '    try { Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue } catch {}',
                '    try { Get-CimInstance Win32_Process -Filter "Name=\'LibreHardwareMonitor.exe\'" | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $exe) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } } catch {}',
                '    Start-Sleep -Milliseconds 200',
                '    $arg = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$wrapper`""',
                '    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arg -WorkingDirectory $wd',
                '    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew',
                '    Register-ScheduledTask -TaskName $taskName -Action $action -Settings $settings -User $origUser -RunLevel Highest -Force | Out-Null',
                '    Start-ScheduledTask -TaskName $taskName',
                '  } catch { $taskError = $_.Exception.Message }',
                '} else {',
                '  $taskError = "当前使用其他管理员账户授权，未创建后台启动任务"',
                '}',
                'if ($taskError) {',
                '  try { Start-Process -FilePath "powershell.exe" -ArgumentList ("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$wrapper`"") -WorkingDirectory $wd -WindowStyle Hidden } catch {}',
                '}',
                'if ($taskError) { [Console]::Error.WriteLine($taskError); exit 2 }',
                'exit 0'
            ].join('\r\n');
            var scriptPath = writeCpuScript('enable-cpu-sensor.ps1', script);
            return await runElevatedCpuScript(scriptPath);
        }
        function cpuTaskUsesWatchdog(cb) {
            exec('schtasks /Query /TN "' + CPU_SENSOR_TASK + '" /XML', { timeout: 5000, windowsHide: true }, function (err, stdout) {
                if (err) { cb(false); return; }
                cb(String(stdout || '').indexOf('run-cpu-sensor.ps1') !== -1);
            });
        }
        function maybeUpgradeCpuSensorTask() {
            if (!cpuTempEnabled || !cpuPanelActive || cpuTaskUpgradeTried) return;
            if (!fs.existsSync(lhmExe())) return;
            cpuTaskUsesWatchdog(function (ok) {
                if (ok || !cpuTempEnabled || !cpuPanelActive) return;
                cpuTaskUpgradeTried = true;
                diag('cpu sensor task upgrade requested');
                startCpuHeartbeat();
                setCpuTempStatus('正在升级 CPU 温度监测后台监控，请允许管理员授权…', '#888');
                launchCpuSensorElevated().then(function (res) {
                    if (res && res.ok) {
                        setCpuTempStatus('', null);
                        diag('cpu sensor task upgraded');
                        log('✓ CPU 温度监测已切换为随面板自动启停', 'ok');
                    } else {
                        var em = (res && res.error) ? res.error : '后台任务注册失败';
                        setCpuTempStatus('CPU 温度监测后台任务升级失败：' + em, '#f48771');
                        diag('cpu sensor task upgrade failed: ' + em);
                    }
                }).catch(function (e) {
                    var msg = (e && e.message) ? e.message : String(e);
                    if (/canceled|取消|拒绝|denied/i.test(msg)) msg = '未获得管理员授权，后台监控未升级';
                    setCpuTempStatus(msg, '#f48771');
                    diag('cpu sensor task upgrade error: ' + msg);
                });
            });
        }
        async function disableCpuSensorComponent() {
            var exe = lhmExe();
            var script = [
                '$ErrorActionPreference = "SilentlyContinue"',
                '$taskName = ' + psQuote(CPU_SENSOR_TASK),
                '$exe = ' + psQuote(exe),
                'try { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch {}',
                'try {',
                '  Get-CimInstance Win32_Process -Filter "Name=\'powershell.exe\'" | Where-Object { $_.CommandLine -and ($_.CommandLine -like "*run-cpu-sensor.ps1*") } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
                '} catch {}',
                'try {',
                '  Get-CimInstance Win32_Process -Filter "Name=\'LibreHardwareMonitor.exe\'" | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $exe) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
                '} catch {}',
                'Start-Sleep -Milliseconds 300',
                '$taskLeft = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue',
                '$procLeft = Get-CimInstance Win32_Process -Filter "Name=\'LibreHardwareMonitor.exe\'" | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -ieq $exe) }',
                'if ($taskLeft -or $procLeft) { [Console]::Error.WriteLine("后台组件未能完全清理"); exit 2 }',
                'exit 0'
            ].join('\r\n');
            var scriptPath = writeCpuScript('disable-cpu-sensor.ps1', script);
            try {
                var res = await runElevatedCpuScript(scriptPath);
                return !!(res && res.ok === true);
            } catch (e) { return false; }
        }

        $('btnCpuTemp').onclick = async function () {
            if (cpuTempBusy) return;
            cpuTempBusy = true;
            updateCpuTempButton();
            try {
                if (cpuTempEnabled) {
                    stopCpuHeartbeat(true);
                    var cleaned = await disableCpuSensorComponent();
                    setCpuTempEnabled(false, true);
                    log(cleaned ? '→ 已停用 CPU 温度监测' : '⚠ 已停用 CPU 温度监测界面，后台组件或自启动项未能清理，请重试并允许管理员授权', cleaned ? 'info' : 'warn');
                    return;
                }
                setCpuTempStatus('正在检测 CPU 温度监测环境…', '#888');
                var probe = await probeCpuTemp();
                if (probe.ok) {
                    setCpuTempEnabled(true, true);
                    applyCpuTemp(probe.temp);
                    log('✓ 已启用 CPU 温度监测', 'ok');
                    return;
                }
                if (probe.reachable && fs.existsSync(lhmExe())) {
                    setCpuTempStatus('组件已启动，但未读取到 CPU 温度。请在系统托盘打开 LibreHardwareMonitor，检查驱动/传感器设置后重试。', '#e5c07b');
                    return;
                }
                setCpuTempStatus('首次启用需下载开源组件 LibreHardwareMonitor（约 6.3 MB）…', '#888');
                await ensureCpuSensorInstalled(function (msg) { setCpuTempStatus(msg, '#888'); });
                setCpuTempStatus('请在弹出的管理员授权窗口中点击“是”，并允许 LibreHardwareMonitor 启动…', '#e5c07b');
                var launchRes = await launchCpuSensorElevated();
                var deadline = Date.now() + 90000;
                var reachedNoTemp = false;
                while (Date.now() < deadline) {
                    await sleep(1200);
                    var pr = await probeCpuTemp();
                    if (pr.reachable) reachedNoTemp = true;
                    if (pr.ok) {
                        setCpuTempEnabled(true, true);
                        applyCpuTemp(pr.temp);
                        var warnStartup = launchRes && launchRes.ok === false;
                        log('✓ 已启用 CPU 温度监测' + (warnStartup ? '（后台启动任务创建失败）' : ''), warnStartup ? 'warn' : 'ok');
                        return;
                    }
                }
                if (reachedNoTemp) {
                    setCpuTempStatus('组件已启动，但未读取到 CPU 温度。请在系统托盘打开 LibreHardwareMonitor，检查驱动/传感器设置后重试。', '#e5c07b');
                } else {
                    setCpuTempStatus('等待 LibreHardwareMonitor 启动超时，请确认已同意管理员授权后重试。', '#f48771');
                }
            } catch (e) {
                var msg = (e && e.message) ? e.message : String(e);
                if (/canceled|取消|拒绝|denied/i.test(msg)) msg = '未获得管理员授权，已取消启用';
                else if (!/网络状态不佳/.test(msg) && /无法下载|下载|HTTP|timeout|连接|ECONN|ENOTFOUND|ETIMEDOUT/i.test(msg)) msg = '网络状态不佳，请重试';
                setCpuTempStatus(msg, '#f48771');
                log('✗ CPU 温度监测启用失败：' + msg, 'err');
            } finally {
                if (!cpuTempEnabled) stopCpuHeartbeat(true);
                cpuTempBusy = false;
                updateCpuTempButton();
            }
        };

        function activateCpuSensorForPanel() {
            if (cpuPanelActive) {
                if (cpuTempEnabled && !cpuTempTimer) startCpuTempPolling();
                return;
            }
            cpuPanelActive = true;
            if (!cpuTempEnabled) return;
            cpuTempMiss = 0;
            cpuTempStatusShown = false;
            setCpuTempStatus('', null);
            startCpuHeartbeat();
            startCpuTempPolling();
            maybeUpgradeCpuSensorTask();
            startCpuSensorOnOpen();
        }
        function deactivateCpuSensorForPanel() {
            if (!cpuPanelActive && !cpuTempTimer && !cpuHeartbeatTimer) return;
            cpuPanelActive = false;
            stopCpuTempPolling();
            // 写 0 让看门狗脚本立即结束 LHM；即使页面被 CEP 直接销毁、JS 事件未触发，心跳过期后看门狗也会结束它
            stopCpuHeartbeat(true);
            diag('cpu sensor panel hidden');
        }
        function parsePanelVisibility(ev) {
            var d = ev && ev.data;
            if (typeof d === 'string') {
                try { d = JSON.parse(d); } catch (e) {
                    var m = /visibility\D+(\d)/i.exec(d);
                    if (m) return parseInt(m[1], 10);
                    if (/^[01]$/.test(d.trim())) return parseInt(d.trim(), 10);
                    return null;
                }
            }
            if (typeof d === 'number' || typeof d === 'boolean') return d;
            if (typeof d === 'string' && /^[01]$/.test(d.trim())) return parseInt(d.trim(), 10);
            if (d && typeof d === 'object') {
                if (d.visibility !== undefined) return d.visibility;
                if (d.visible !== undefined) return d.visible;
            }
            return null;
        }

        // 完整卸载：先停轮询/心跳并清理计划任务与 LibreHardwareMonitor 进程，再删除数据目录
        window.__uninstallCpuSensor = async function () {
            var hadComponent = cpuTempEnabled || fs.existsSync(lhmDir());
            cpuPanelActive = false;
            stopCpuTempPolling();
            stopCpuHeartbeat(true);
            setCpuTempEnabled(false, false);
            if (!hadComponent) return true;
            try {
                return !!(await disableCpuSensorComponent());
            } catch (e) {
                return false;
            }
        };

        (function initCpuTemp() {
            updateCpuTempButton();
            var saved = false;
            try { saved = localStorage.getItem(CPU_TEMP_KEY) === '1'; } catch (e) {}
            if (saved) {
                cpuTempEnabled = true;
                setCpuTempVisible(true);
                setCpuTempStatus('', null);
                updateCpuTempButton();
                startCpuHeartbeat();
                startCpuTempPolling();
                maybeUpgradeCpuSensorTask();
                startCpuSensorOnOpen();
            } else {
                setCpuTempVisible(false);
                updateCpuTempButton();
            }
        })();

        // CEP 关闭/隐藏面板时不会稳定触发 beforeunload，监听 WindowVisibilityChanged 和页面可见性
        try {
            if (window.__adobe_cep__ && window.__adobe_cep__.addEventListener) {
                window.__adobe_cep__.addEventListener('com.adobe.csxs.events.WindowVisibilityChanged', function (ev) {
                    var vis = parsePanelVisibility(ev);
                    var hidden = vis === 0 || vis === '0' || vis === false;
                    if (hidden) deactivateCpuSensorForPanel();
                    else activateCpuSensorForPanel();
                });
            }
        } catch (e) {}
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) deactivateCpuSensorForPanel();
            else activateCpuSensorForPanel();
        });
        window.addEventListener('beforeunload', deactivateCpuSensorForPanel);
        window.addEventListener('pagehide', deactivateCpuSensorForPanel);
        window.addEventListener('unload', deactivateCpuSensorForPanel);

        setInterval(function () {
            var cpu = cpuUsage();
            setRing($('monCpu'), cpu);
            $('monCpuTxt').textContent = cpu + '%';
            updateRam();
            updateGpu();
        }, 2000);
        setTimeout(function () { cpuUsage(); updateRam(); updateGpu(); }, 500);
    })();
    // 鼠标单击按钮边框动效（事件委托，覆盖页面内所有静态与动态生成的按钮）
    (function initButtonClickEffect() {
        if (window.__btnClickFxBound) return;
        window.__btnClickFxBound = true;
        document.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            var el = e.target;
            var btn = el && el.closest ? el.closest('button') : null;
            if (!btn || btn.disabled) return;
            btn.classList.remove('btn-click-pulse');
            void btn.offsetWidth;
            btn.classList.add('btn-click-pulse');
            if (btn.__clickFxTimer) clearTimeout(btn.__clickFxTimer);
            btn.__clickFxTimer = setTimeout(function () {
                btn.classList.remove('btn-click-pulse');
            }, 540);
        }, true);
    })();
    // ---------- 完整卸载插件（安全提醒确认 + 随机验证码校验） ----------
    (function initUninstallPlugin() {
        var overlay = $('uninstallOverlay');
        var btnOpen = $('btnUninstallPlugin');
        if (!overlay || !btnOpen) return;
        var stepConfirm = $('uninstallStepConfirm');
        var stepCaptcha = $('uninstallStepCaptcha');
        var stepClose = $('uninstallStepClose');
        var stepProgress = $('uninstallStepProgress');
        var stepResult = $('uninstallStepResult');
        var codeEl = $('uninstallCaptchaCode');
        var inputEl = $('uninstallCaptchaInput');
        var errorEl = $('uninstallCaptchaError');
        var resultTitle = $('uninstallResultTitle');
        var resultDesc = $('uninstallResultDesc');
        var resultDetail = $('uninstallResultDetail');
        var currentCode = '';
        var CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

        function showStep(name) {
            var map = { confirm: stepConfirm, captcha: stepCaptcha, close: stepClose, progress: stepProgress, result: stepResult };
            Object.keys(map).forEach(function (k) {
                if (map[k]) map[k].style.display = (k === name) ? '' : 'none';
            });
        }
        function openOverlay() {
            overlay.style.display = 'flex';
            overlay.setAttribute('aria-hidden', 'false');
        }
        function closeOverlay() {
            overlay.style.display = 'none';
            overlay.setAttribute('aria-hidden', 'true');
            currentCode = '';
            if (inputEl) inputEl.value = '';
            if (errorEl) errorEl.textContent = '';
        }
        function showResult(ok, desc, detail, title) {
            resultTitle.textContent = title || (ok ? '✅ 卸载完成' : '⚠️ 无法完成卸载');
            resultDesc.textContent = desc || '';
            resultDetail.textContent = detail || '';
            resultDetail.style.display = detail ? '' : 'none';
            showStep('result');
            openOverlay();
        }
        function generateCode() {
            var code = '';
            try {
                var arr = new Uint32Array(5);
                var c = window.crypto || window.msCrypto;
                if (c && c.getRandomValues) c.getRandomValues(arr);
                else for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 0xffffffff);
                for (var j = 0; j < 5; j++) code += CAPTCHA_CHARS.charAt(arr[j] % CAPTCHA_CHARS.length);
            } catch (e) {
                for (var k = 0; k < 5; k++) code += CAPTCHA_CHARS.charAt(Math.floor(Math.random() * CAPTCHA_CHARS.length));
            }
            return code || '7X9K2';
        }
        function isBusy() {
            return !!(taskBusy || liveSyncTimer || state.promptId || state.apiAbortController);
        }
        function prepareCaptcha() {
            currentCode = generateCode();
            codeEl.textContent = currentCode;
            inputEl.value = '';
            errorEl.textContent = '';
            showStep('captcha');
            setTimeout(function () { try { inputEl.focus(); } catch (e) {} }, 30);
        }
        function cleanupCepDebugModeRegistry(extensionDir) {
            var out = { deleted: 0, skipped: false, others: [], failed: false };
            try {
                var fsMod = require('fs');
                var pathMod = require('path');
                var cpMod = require('child_process');
                var appData = process.env.APPDATA || '';
                var extRoot = appData ? pathMod.join(appData, 'Adobe', 'CEP', 'extensions') : '';
                var current = extensionDir ? pathMod.resolve(String(extensionDir)).toLowerCase() : '';
                if (extRoot && fsMod.existsSync(extRoot)) {
                    var names = fsMod.readdirSync(extRoot);
                    for (var i = 0; i < names.length; i++) {
                        var full = pathMod.join(extRoot, names[i]);
                        try {
                            if (current && pathMod.resolve(full).toLowerCase() === current) continue;
                            if (!fsMod.statSync(full).isDirectory()) continue;
                            if (fsMod.existsSync(pathMod.join(full, 'CSXS', 'manifest.xml'))) out.others.push(full);
                        } catch (e1) {}
                    }
                }
                // 还有其他 CEP 插件目录时保守跳过，避免影响其他开发版插件
                if (out.others.length) {
                    out.skipped = true;
                    return out;
                }
                var regExe = pathMod.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
                for (var v = 6; v <= 14; v++) {
                    try {
                        cpMod.execFileSync(regExe, ['delete', 'HKCU\\Software\\Adobe\\CSXS.' + v, '/v', 'PlayerDebugMode', '/f'], {
                            windowsHide: true, timeout: 5000, stdio: 'ignore'
                        });
                        out.deleted++;
                    } catch (e2) {}
                }
            } catch (e3) {
                out.failed = true;
            }
            return out;
        }
        async function runUninstall() {
            showStep('progress');
            diag('uninstall start');
            log('→ 开始完整卸载插件');
            var warnings = [];
            var cpuCleaned = true;
            try {
                if (window.__uninstallCpuSensor) cpuCleaned = await window.__uninstallCpuSensor();
            } catch (e) { cpuCleaned = false; }
            if (!cpuCleaned) {
                warnings.push('LibreHardwareMonitor 后台组件未能完全停止（可能取消了管理员授权）；请退出托盘中的 LibreHardwareMonitor。');
            }
            var extensionDir = '';
            var dataDir = '';
            try { extensionDir = (window.PS && window.PS.extensionPath) ? window.PS.extensionPath() : ''; } catch (e) {}
            try { dataDir = (window.PS && window.PS.dataDir) ? window.PS.dataDir() : ''; } catch (e) {}
            extensionDir = String(extensionDir || '').replace(/^\/+([A-Za-z]:)/, '$1');
            dataDir = String(dataDir || '').replace(/^\/+([A-Za-z]:)/, '$1');
            var result = { errors: [], deferred: false, removedExtension: false, removedData: false, leftovers: [] };
            // 先停止本面板所有写入，避免删除数据目录后被计时器/日志重新创建
            if (window.__prefsDisable) window.__prefsDisable();
            window.__diagDisabled = true;
            try { localStorage.clear(); } catch (e3) {}
            try { sessionStorage.clear(); } catch (e4) {}
            try {
                if (!window.ComfyUninstaller || !window.ComfyUninstaller.create) throw new Error('卸载模块未加载');
                var uninstaller = window.ComfyUninstaller.create();
                // 直接由本进程删除插件目录/配置/可删除的临时文件；不启动 wmic、cmd、批处理或 taskkill，避免被杀毒软件误拦截
                var r = uninstaller.removePluginFiles({
                    extensionDir: extensionDir,
                    dataDir: dataDir
                });
                if (r) result = r;
            } catch (e2) {
                result.errors.push('卸载执行异常：' + (e2.message || e2));
            }
            var errors = result.errors || [];
            if (!result.validExtension || !result.removedExtension) {
                log('✗ 卸载未完成：插件安装目录删除失败', 'err');
                showResult(false, '无法删除插件安装目录，插件尚未卸载，Photoshop 保持运行。', errors.slice(0, 6).join('\n') || '请检查目录权限或关闭占用后重试。');
                return;
            }
            if (result.validData && !result.removedData) {
                warnings.push('部分配置或缓存文件被占用，将在 Photoshop 退出后由系统清理。');
            }
            var regClean = cleanupCepDebugModeRegistry(extensionDir);
            if (regClean.skipped) {
                log('→ 检测到其他 CEP 扩展，保留 PlayerDebugMode 注册表');
                warnings.push('检测到其他 CEP 扩展，已保留 CEP 调试模式注册表设置。');
            } else if (regClean.deleted > 0) {
                log('→ 已清理 PlayerDebugMode 注册表（' + regClean.deleted + ' 项）');
            } else if (regClean.failed) {
                warnings.push('未能清理 CEP 调试模式注册表，请手动检查 HKCU\\Software\\Adobe\\CSXS.6~14。');
            }
            log('→ 插件文件已清理，正在关闭 Photoshop');
            var quitRequested = false;
            var quitFailed = false;
            try {
                if (window.PS && window.PS.evalScript) {
                    // Photoshop 没有 app.quit()，使用原生 Action Manager 的 quit 命令，正常触发保存提示
                    var quitJsx = '(function(){try{app.displayDialogs=DialogModes.ALL;executeAction(charIDToTypeID("quit"),undefined,DialogModes.ALL);return "OK";}catch(e){return "__quit_err__:"+e.message;}})()';
                    window.PS.evalScript(quitJsx, function (res) {
                        var s = String(res || '');
                        if (s.indexOf('__quit_err__') === 0) quitFailed = true;
                    });
                    quitRequested = true;
                }
            } catch (e5) { quitRequested = false; }
            if (!quitRequested) {
                showResult(false, '插件文件已删除，但无法自动关闭 Photoshop，请手动退出 Photoshop。', warnings.join('\n'), '⚠️ 请手动退出 Photoshop');
                return;
            }
            setTimeout(function () {
                if (overlay.style.display === 'none') return;
                if (quitFailed) {
                    showResult(false, '插件文件已删除，但无法自动关闭 Photoshop，请手动退出 Photoshop。', warnings.join('\n'), '⚠️ 请手动退出 Photoshop');
                    return;
                }
                showResult(true, '插件文件已删除，已请求关闭 Photoshop。若弹出保存提示，请先处理未保存的文档。', warnings.join('\n'), '⏳ 正在关闭 Photoshop');
            }, 1800);
        }

        btnOpen.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            try { closeSettingsSidebars(); } catch (e) {}
            var dd = $('settingsDropdown');
            if (dd) dd.style.display = 'none';
            if (isBusy()) {
                showResult(false, '当前有任务正在运行，请先停止任务或实时联动后再卸载插件。', '');
                return;
            }
            currentCode = '';
            inputEl.value = '';
            errorEl.textContent = '';
            showStep('confirm');
            openOverlay();
        });
        $('btnUninstallCancel').addEventListener('click', closeOverlay);
        $('btnUninstallConfirm').addEventListener('click', function () {
            if (isBusy()) {
                showResult(false, '当前有任务正在运行，请先停止任务或实时联动后再卸载插件。', '');
                return;
            }
            prepareCaptcha();
        });
        $('btnUninstallCaptchaCancel').addEventListener('click', closeOverlay);
        $('btnUninstallCaptchaConfirm').addEventListener('click', function () {
            var val = (inputEl.value || '').trim().toUpperCase();
            if (!val || val !== currentCode) {
                errorEl.textContent = val ? '验证码错误，请重新输入。' : '请输入验证码。';
                try { inputEl.focus(); } catch (e) {}
                return;
            }
            errorEl.textContent = '';
            showStep('close');
        });
        $('btnUninstallCloseCancel').addEventListener('click', closeOverlay);
        $('btnUninstallCloseConfirm').addEventListener('click', function () {
            runUninstall();
        });
        inputEl.addEventListener('input', function () {
            inputEl.value = (inputEl.value || '').toUpperCase();
            if (errorEl.textContent) errorEl.textContent = '';
        });
        inputEl.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                $('btnUninstallCaptchaConfirm').click();
            }
        });
        $('btnUninstallResultClose').addEventListener('click', closeOverlay);
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay && stepConfirm.style.display !== 'none') closeOverlay();
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && overlay.style.display !== 'none' && stepProgress.style.display === 'none') closeOverlay();
        });
    })();

    applyComplexSettings();
    initMaskBrush();
    setBusy(false);
    restoreActiveTask();
    diag('init done, comfyDir="' + ($('comfyDir') ? $('comfyDir').value : '') + '"');
    checkComfyStatus();
})();
