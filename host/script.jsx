// script.jsx —— ComfyUI-PS-Bridge 的 Photoshop ExtendScript 宿主库
// 由 CEP 面板通过 evalScript 调用 psDispatch(...) 完成取图 / 导图 / 探活。
// 安装后在 Photoshop 里：窗口 > 扩展 > ComfyUI ↔ PS 桥接

// 统一出口：psDispatch('cmd', a, b, c, d, e) => "OK::..." 或 "ERROR::..."
function psDispatch(cmd, a, b, c, d, e, f, g) {
    try {
        // 关闭 PS 脚本过程中的对话框（避免“合并拷贝不可用”等弹窗打断流程）
        try { app.displayDialogs = DialogModes.NO; } catch (e) {}
        if (cmd === 'version')  return 'OK::' + String(app.version);
        if (cmd === 'temp')     return 'OK::' + Folder.temp.fsName.replace(/\\/g, '/');
        if (cmd === 'ping')     return 'OK::ps-' + String(app.version);
        if (cmd === 'capture')  return psCapture(a, b, c);
        if (cmd === 'import')   return psImport(a, b, c, d, e, f, g);
        if (cmd === 'exists')   return File(a).exists ? 'OK::1' : 'OK::0';
        if (cmd === 'pick_file') return psPickFile();
        if (cmd === 'pick_batch') return psPickBatchFiles();
        if (cmd === 'pick_batch_files') return psPickBatchFiles();
        if (cmd === 'pick_batch_folder') return psPickBatchFolder();
        if (cmd === 'pick_video') return psPickVideo();
        if (cmd === 'pick_avatar') return psPickAvatar();
        if (cmd === 'pick_theme_bg') return psPickThemeBg();
        if (cmd === 'new_layer') return psNewLayer(a);
        if (cmd === 'get_layers') return psGetLayers();
        if (cmd === 'capture_layer') return psCaptureLayer(a, b);
        if (cmd === 'run_script') return psRunScript(a);
        if (cmd === 'start_comfy') return psStartComfy(a);
        if (cmd === 'stop_comfy') return psStopComfy(a);
        if (cmd === 'canvas_size') return psResizeCanvas(a, b);
        if (cmd === 'outpaint_canvas') return psOutpaintCanvas(a, b, c, d);
        if (cmd === 'doc_size') {
            var doc = app.activeDocument;
            if (!doc) return 'ERROR::没有打开的文档';
            var w = Math.round(doc.width.value);
            var h = Math.round(doc.height.value);
            // 获取活动图层的位置和尺寸
            var layer = doc.activeLayer;
            var lx = 0, ly = 0, lw = 0, lh = 0;
            if (layer) {
                try {
                    var b = layer.bounds;
                    lx = Math.round(b[0].value);
                    ly = Math.round(b[1].value);
                    lw = Math.round(b[2].value - b[0].value);
                    lh = Math.round(b[3].value - b[1].value);
                } catch (e) {}
            }
            // 返回格式: 画布宽x画布高|图层Xx图层Yx图层宽x图层高
            return 'OK::' + w + 'x' + h + '|' + lx + 'x' + ly + 'x' + lw + 'x' + lh;
        }
        return 'ERROR::未知命令 ' + cmd;
    } catch (e) {
        return 'ERROR::' + (e.message || String(e));
    }
}

// 调整当前文档画布尺寸（以画布中点为原点扩展/收缩，不改动像素内容）
function psResizeCanvas(w, h) {
    var doc = app.activeDocument;
    if (!doc) return 'ERROR::没有打开的文档';
    var tw = Math.round(Number(w) || 0);
    var th = Math.round(Number(h) || 0);
    if (tw <= 0 || th <= 0) return 'ERROR::宽高无效';
    if (tw > 30000 || th > 30000) return 'ERROR::宽高超出 PS 上限（30000px）';
    var cw = Math.round(doc.width.value);
    var ch = Math.round(doc.height.value);
    if (cw === tw && ch === th) return 'OK::' + cw + 'x' + ch;
    doc.resizeCanvas(UnitValue(tw, 'px'), UnitValue(th, 'px'), AnchorPosition.MIDDLECENTER);
    return 'OK::' + Math.round(doc.width.value) + 'x' + Math.round(doc.height.value);
}

// 外补画板：按四边留白调整画布，并把活动图层移到 (left, top)
function psOutpaintCanvas(l, t, r, b) {
    var doc = app.activeDocument;
    if (!doc) return 'ERROR::没有打开的文档';
    var L = Math.round(Number(l) || 0);
    var T = Math.round(Number(t) || 0);
    var R = Math.round(Number(r) || 0);
    var B = Math.round(Number(b) || 0);
    if (L < 0 || T < 0 || R < 0 || B < 0) return 'ERROR::外补边距不能为负数';
    var layer = doc.activeLayer;
    if (!layer) return 'ERROR::没有活动图层';
    var bb;
    try { bb = layer.bounds; } catch (e) { return 'ERROR::无法读取图层边界（图层可能为空）'; }
    var lw = Math.round((bb[2] - bb[0]).as('px'));
    var lh = Math.round((bb[3] - bb[1]).as('px'));
    if (lw <= 0 || lh <= 0) return 'ERROR::活动图层为空，无法计算画布';
    var tw = Math.round(lw + L + R);
    var th = Math.round(lh + T + B);
    if (tw > 30000 || th > 30000) return 'ERROR::画布超出 PS 上限（30000px）';
    var cw = Math.round(doc.width.value);
    var ch = Math.round(doc.height.value);
    if (cw !== tw || ch !== th) {
        doc.resizeCanvas(UnitValue(tw, 'px'), UnitValue(th, 'px'), AnchorPosition.MIDDLECENTER);
    }
    // 把图层移动到 (L, T)，保证四边留白精确
    var nb = layer.bounds;
    var curX = nb[0].as('px');
    var curY = nb[1].as('px');
    var dx = L - curX;
    var dy = T - curY;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        try {
            if (layer.isBackgroundLayer) layer.isBackgroundLayer = false;
        } catch (e) {}
        layer.translate(UnitValue(dx, 'px'), UnitValue(dy, 'px'));
    }
    return 'OK::' + Math.round(doc.width.value) + 'x' + Math.round(doc.height.value) + '|' + L + 'x' + T + 'x' + lw + 'x' + lh;
}

// 让用户选择一个图片文件，返回文件路径
function psPickFile() {
    var f = File.openDialog('选择参考图', 'Image Files:*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif;*.tiff;*.tif;*.psd');
    if (f) return 'OK::' + f.fsName.replace(/\\/g, '/');
    return 'ERROR::已取消';
}

// 批量任务：直接弹出系统文件选择框（支持多选），返回 files|p1|p2（单选为 file|path）
function psPickBatchFiles() {
    var oldDialogs = app.displayDialogs;
    try { app.displayDialogs = DialogModes.ALL; } catch (e) {}
    var f = File.openDialog('选择图片文件', 'Image Files:*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif;*.tif;*.tiff;*.psd', true);
    try { app.displayDialogs = oldDialogs; } catch (e) {}
    if (!f) return 'ERROR::已取消';
    if (f instanceof Array) {
        var arr = [];
        for (var i = 0; i < f.length; i++) arr.push(f[i].fsName.replace(/\\/g, '/'));
        return 'OK::files|' + arr.join('|');
    }
    return 'OK::file|' + f.fsName.replace(/\\/g, '/');
}

// 批量任务：直接弹出系统文件夹选择框，返回 folder|path
function psPickBatchFolder() {
    var oldDialogs = app.displayDialogs;
    try { app.displayDialogs = DialogModes.ALL; } catch (e) {}
    var d = Folder.selectDialog('选择图片文件夹');
    try { app.displayDialogs = oldDialogs; } catch (e) {}
    if (!d) return 'ERROR::已取消';
    return 'OK::folder|' + d.fsName.replace(/\\/g, '/');
}

// 让用户选择一个视频文件，返回文件路径
function psPickVideo() {
    var f = File.openDialog('选择参考视频', 'Video Files:*.mp4;*.webm;*.mov;*.avi;*.mkv;*.gif');
    if (f) return 'OK::' + f.fsName.replace(/\\/g, '/');
    return 'ERROR::已取消';
}

// 让用户选择头像文件（图片+视频）
function psPickAvatar() {
    var f = File.openDialog('选择头像（支持图片和视频）', 'Avatar Files:*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.svg;*.mp4;*.webm;*.mov;*.avi;*.mkv');
    if (f) return 'OK::' + f.fsName.replace(/\\/g, '/');
    return 'ERROR::已取消';
}

// 让用户选择面板图像背景（支持 GIF 动图）
function psPickThemeBg() {
    var f = File.openDialog('选择面板背景图（支持 GIF 动图）', 'Image Files:*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.svg');
    if (f) return 'OK::' + f.fsName.replace(/\\/g, '/');
    return 'ERROR::已取消';
}

// 新建黑色填充图层
function psNewLayer(name) {
    if (!app.activeDocument) return 'ERROR::没有打开的文档';
    var doc = app.activeDocument;
    var layer = doc.artLayers.add();
    layer.name = name || '画布';
    // 填充黑色
    var sel = doc.selection;
    sel.selectAll();
    var black = new SolidColor();
    black.rgb.red = 0;
    black.rgb.green = 0;
    black.rgb.blue = 0;
    sel.fill(black);
    sel.deselect();
    return 'OK::已新建黑色图层: ' + layer.name;
}

// 获取所有图层名，返回 "OK::layer1|layer2|layer3"
function psGetLayers() {
    if (!app.activeDocument) return 'ERROR::没有打开的文档';
    var doc = app.activeDocument;
    var names = [];
    for (var i = 0; i < doc.layers.length; i++) {
        names.push(doc.layers[i].name);
    }
    return 'OK::' + names.join('|');
}

// 执行外部脚本（VBS/BAT/EXE）
// 启动 ComfyUI（隐藏窗口，不打开浏览器）
// 启动 ComfyUI（移植自 bat 脚本，自动检测路径）
function psStartComfy(comfyDir) {
    try {
        var root = comfyDir.replace(/\//g, '\\');
        var workDir = root + '\\ComfyUI';
        var pyw = root + '\\python\\pythonw.exe';

        if (!File(pyw).exists) return 'ERROR::未找到 pythonw.exe: ' + pyw;
        if (!File(workDir + '\\main.py').exists) return 'ERROR::未找到 main.py';

        // 检测 git
        var gitExe = '';
        var gitPaths = [
            root + '\\git\\bin\\git.exe',
            'C:\\Program Files\\Git\\cmd\\git.exe',
            'C:\\Program Files\\Git\\bin\\git.exe'
        ];
        for (var i = 0; i < gitPaths.length; i++) {
            if (File(gitPaths[i]).exists) { gitExe = gitPaths[i]; break; }
        }

        // 组装 PowerShell 启动命令
        var psCmd = '$git=';
        if (gitExe) {
            psCmd += '"' + gitExe + '"; ';
            psCmd += '$env:GIT_PYTHON_GIT_EXECUTABLE=$git; ';
        } else {
            psCmd += '""; ';
        }
        psCmd += 'Start-Process -FilePath "' + pyw + '" ';
        psCmd += '-ArgumentList "main.py","--windows-standalone-build","--enable-cors" ';
        psCmd += '-WorkingDirectory "' + workDir + '" ';
        psCmd += '-RedirectStandardOutput "' + workDir + '\\comfyui_run.log" ';
        psCmd += '-RedirectStandardError "' + workDir + '\\comfyui_run_err.log" ';
        psCmd += '-WindowStyle Hidden';

        var shell = new ActiveXObject('WScript.Shell');
        shell.Run('powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "' + psCmd + '"', 0, false);
        return 'OK::已启动 ComfyUI: ' + workDir;
    } catch (e) {
        return 'ERROR::启动失败: ' + (e.message || e);
    }
}

// 停止 ComfyUI（移植自 bat 脚本，自动检测路径）
function psStopComfy(comfyDir) {
    try {
        var root = comfyDir.replace(/\//g, '\\');
        var pyw = root + '\\python\\pythonw.exe';

        if (!File(pyw).exists) return 'ERROR::未找到 pythonw.exe';

        // 用 PowerShell 精准结束 pythonw 进程
        var psCmd = 'Get-Process -Name pythonw -ErrorAction SilentlyContinue | ';
        psCmd += 'Where-Object { $_.Path -like "' + pyw + '" } | ';
        psCmd += 'Stop-Process -Force';

        var shell = new ActiveXObject('WScript.Shell');
        shell.Run('powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "' + psCmd + '"', 0, false);
        return 'OK::已发送停止命令';
    } catch (e) {
        return 'ERROR::停止失败: ' + (e.message || e);
    }
}
// ---------- 图层可见性快照 / 恢复 ----------
// 递归记录文档内所有图层（含组内子图层）的可见状态，取图结束后按原样恢复
function snapshotLayerVisibility(doc) {
    var snap = [];
    function walk(container) {
        for (var i = 0; i < container.layers.length; i++) {
            var l = container.layers[i];
            try { snap.push([l, l.visible]); } catch (e) {}
            if (l.typename === 'LayerSet') {
                try { walk(l); } catch (e2) {}
            }
        }
    }
    try { walk(doc); } catch (e) {}
    return snap;
}
function restoreLayerVisibility(snap) {
    if (!snap) return;
    for (var i = snap.length - 1; i >= 0; i--) {
        try { snap[i][0].visible = snap[i][1]; } catch (e) {}
    }
}

// target 是否为 grp 的后代（用于判断组是否为目标的祖先）
function isDescendantOf(target, grp) {
    var p = target ? target.parent : null;
    while (p && p.typename === 'LayerSet') {
        if (p === grp) return true;
        p = p.parent;
    }
    return false;
}

// 只让目标图层（及其祖先组）可见，其余图层隐藏
function soloLayer(doc, layer) {
    function hideExcept(container) {
        for (var i = 0; i < container.layers.length; i++) {
            var l = container.layers[i];
            if (l === layer) continue;
            if (l.typename === 'LayerSet' && isDescendantOf(layer, l)) {
                try { l.visible = true; } catch (e) {}
                hideExcept(l);
            } else {
                try { if (l.visible) l.visible = false; } catch (e2) {}
            }
        }
    }
    try { hideExcept(doc); } catch (e) {}
    try { layer.visible = true; } catch (e3) {}
}

// 捕获指定图层到文件
// 方案：隐藏其他图层 -> 在原文档上 saveAs PNG -> 恢复图层（不新建文档，不闪窗口）
function psCaptureLayer(layerName, outPath) {
    if (!app.activeDocument) return 'ERROR::没有打开的文档';
    var doc = app.activeDocument;
    var target = null;

    for (var i = 0; i < doc.layers.length; i++) {
        if (doc.layers[i].name === layerName) {
            target = doc.layers[i];
        }
    }
    if (!target) return 'ERROR::图层不存在: ' + layerName;

    var visSnap = snapshotLayerVisibility(doc);
    try {
        soloLayer(doc, target);
        saveAsPng(doc, outPath);
        return 'OK::saved ' + outPath;
    } catch (e) {
        return 'ERROR::' + (e.message || String(e));
    } finally {
        // 取图结束后按取图前的状态原样恢复所有图层可见性
        restoreLayerVisibility(visSnap);
    }
}

// 在选区里复制：优先合并拷贝（含所有可见图层），不可用时回退到活动图层拷贝
function copySelection(src, mergedFirst) {
    var ok = false;
    if (mergedFirst) {
        try { src.selection.copy(true); ok = true; } catch (e) {}
    }
    if (!ok) {
        try { src.selection.copy(false); ok = true; } catch (e) {
            throw new Error('无法复制选区内容（' + (e.message || e) + '）');
        }
    }
    return ok;
}

// 导出：active_document / active_layer / selected_area -> PNG(带透明) 到 outPath
// 返回 "OK::saved <outPath>|x=<topLeftX>|y=<topLeftY>|w=<宽>|h=<高>"，
// x/y/w/h 为该来源在画布中的位置与原始尺寸，供“就地粘贴”回写时对齐原位并缩放到一致大小。
function psCapture(mode, outPath, keepSelection) {
    var src = app.activeDocument;
    if (!src) throw new Error('没有打开的文档');
    var doc2 = null;
    var ox = 0, oy = 0, w = 0, h = 0;
    var closeDoc2 = false;
    var visSnap = null;

    if (mode === 'active_document') {
        doc2 = src;
        ox = 0; oy = 0;
        w = Math.round(src.width.value);
        h = Math.round(src.height.value);
    } else if (mode === 'active_layer') {
        var layer = src.activeLayer;
        if (!layer) throw new Error('没有活动图层');
        var b = layer.bounds;
        w = Math.ceil(b[2].value - b[0].value);
        h = Math.ceil(b[3].value - b[1].value);
        if (w < 1 || h < 1) throw new Error('活动图层为空或不可见');
        ox = b[0].value; oy = b[1].value;
        // 先记录所有图层可见性，再只显示目标图层（含祖先组），直接在原文档导出
        visSnap = snapshotLayerVisibility(src);
        soloLayer(src, layer);
        doc2 = src;
    } else if (mode === 'selected_area') {
        var bb = null;
        try { bb = src.selection.bounds; } catch (eSel) { bb = null; }
        if (!bb || bb.length < 4) throw new Error('没有设置选区');
        w = Math.ceil(bb[2].value - bb[0].value);
        h = Math.ceil(bb[3].value - bb[1].value);
        if (w < 1 || h < 1) throw new Error('没有设置选区');
        ox = bb[0].value; oy = bb[1].value;
        copySelection(src, true);   // 合并拷贝优先，失败回退活动图层
        doc2 = app.documents.add(w, h, src.resolution, 'ps_export', NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
        closeDoc2 = true;
        doc2.paste();
        doc2.selection.deselect();
    } else {
        throw new Error('未知导出模式 ' + mode);
    }

    try {
        saveAsPng(doc2, outPath);
    } finally {
        // 取图结束后按取图前的状态原样恢复所有图层可见性
        restoreLayerVisibility(visSnap);
    }
    if (closeDoc2) doc2.close(SaveOptions.DONOTSAVECHANGES);
    try { app.activeDocument = src; } catch (e) {}
    // 取消选区（除非调用方要求保留，例如就地粘贴回写需要选区位置）
    if (!keepSelection) {
        try { src.selection.deselect(); } catch (e) {}
    }

    return 'OK::saved ' + outPath + '|x=' + ox + '|y=' + oy + '|w=' + w + '|h=' + h;
}

// 导出图片：根据扩展名自动选择 JPEG（默认，快 10-50 倍）或 PNG（需要透明时）
// JPEG quality=11（最高质量），ComfyUI 输入图完全够用
function saveAsPng(doc, outPath) {
    var file = new File(outPath);
    if (/\.jpe?g$/i.test(outPath)) {
        var jpgOpts = new JPEGSaveOptions();
        jpgOpts.quality = 11;
        jpgOpts.matte = MatteType.NONE;
        doc.saveAs(file, jpgOpts, true);
    } else {
        var pngOpts = new PNGSaveOptions();
        pngOpts.compression = 1;
        pngOpts.interlaced = false;
        doc.saveAs(file, pngOpts, true);
    }
}

// 导入：new_document / new_layer / paste_in_place / place_smart_object
// placeX/placeY（可选）：就地粘贴时把粘贴内容左上角对齐到该坐标（用于选区/图层原位回写）
// tw/th（可选）：把生成图先缩放到该尺寸再粘贴，保证回写后与选区/图层原始大小一致
function psImport(path, mode, docName, placeX, placeY, tw, th) {
    var file = new File(path);
    if (!file.exists) throw new Error('待导入文件不存在: ' + path);

    // 视频/动画文件：作为智能对象置入当前文档
    if (mode === 'place_smart_object') {
        return psPlaceSmartObject(path, docName);
    }

    var doc = app.open(file);

    // 先缩放到目标尺寸（就地粘贴 / 新建图层时使用，避免 ComfyUI 输出尺寸和选区不一致）
    if ((mode === 'new_layer' || mode === 'paste_in_place') && tw > 0 && th > 0) {
        try {
            doc.resizeImage(tw, th, doc.resolution, ResampleMethod.BICUBIC);
        } catch (e) {
            throw new Error('缩放回写图失败: ' + (e.message || e));
        }
    }

    if (mode === 'new_document') {
        try { doc.name = docName; } catch (e) {}
        app.activeDocument = doc;
    } else if (mode === 'new_layer' || mode === 'paste_in_place') {
        app.activeDocument = doc;
        doc.selection.selectAll();
        doc.selection.copy();
        doc.close(SaveOptions.DONOTSAVECHANGES);
        var target = app.activeDocument;
        if (!target) throw new Error('没有目标文档可粘贴');
        target.paste();
        var pasted = target.activeLayer;
        if (mode === 'new_layer') {
            pasted.translate(-(pasted.bounds[0].value), -(pasted.bounds[1].value));
        } else if (mode === 'paste_in_place') {
            if (placeX !== undefined && placeX !== null && placeY !== undefined && placeY !== null) {
                pasted.translate(placeX - pasted.bounds[0].value, placeY - pasted.bounds[1].value);
            }
        }
        app.activeDocument = target;
    } else {
        throw new Error('未知导入模式 ' + mode);
    }
    return 'OK::imported ' + docName;
}

// 把视频/动画文件作为智能对象置入当前文档
function psPlaceSmartObject(path, docName) {
    var file = new File(path);
    if (!file.exists) throw new Error('文件不存在: ' + path);
    if (!app.activeDocument) throw new Error('没有打开的文档，无法置入智能对象');

    var target = app.activeDocument;
    var idPlc = charIDToTypeID("Plc ");
    var desc = new ActionDescriptor();
    desc.putPath(charIDToTypeID("null"), file);
    desc.putEnumerated(charIDToTypeID("FTcs"), charIDToTypeID("QCSt"), charIDToTypeID("Qcsa"));
    try {
        executeAction(idPlc, desc, DialogModes.NO);
    } catch (e) {
        var opened = app.open(file);
        try { opened.name = docName; } catch (e2) {}
        app.activeDocument = opened;
        return 'OK::opened ' + docName;
    }
    try { target.activeLayer.name = docName; } catch (e) {}
    app.activeDocument = target;
    return 'OK::smart_object ' + docName;
}

// 供面板用：把脚本里的函数挂到全局，便于手动调试
(function () { $.global.psDispatch = psDispatch; })();
