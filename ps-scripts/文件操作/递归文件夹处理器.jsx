/*
 * RecursiveFolderProcessor.jsx
 * Processes images recursively through an entire folder tree.
 * Applies resize, format conversion, and maintains folder structure.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Recursive Folder Processor");

        var srcPanel = dlg.add("panel", undefined, "Source Root Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 40;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var dstPanel = dlg.add("panel", undefined, "Destination Root Folder");
        dstPanel.orientation = "row";
        var dstField = dstPanel.add("edittext", undefined, "");
        dstField.characters = 40;
        var dstBtn = dstPanel.add("button", undefined, "Browse...");

        var optPanel = dlg.add("panel", undefined, "Processing Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var resizeChk = optPanel.add("checkbox", undefined, "Resize (max dimension)");
        resizeChk.value = true;
        var maxDimGrp = optPanel.add("group");
        maxDimGrp.add("statictext", undefined, "   Max dimension (px):");
        var maxDimField = maxDimGrp.add("edittext", undefined, "2048");
        maxDimField.characters = 8;

        var convertChk = optPanel.add("checkbox", undefined, "Convert to sRGB");
        convertChk.value = true;

        var sharpenChk = optPanel.add("checkbox", undefined, "Apply output sharpening");
        sharpenChk.value = false;

        var fmtGrp = optPanel.add("group");
        fmtGrp.add("statictext", undefined, "Output format:");
        var fmtDrop = fmtGrp.add("dropdownlist", undefined, ["JPEG", "PNG", "TIFF"]);
        fmtDrop.selection = 0;

        var qualGrp = optPanel.add("group");
        qualGrp.add("statictext", undefined, "JPEG quality:");
        var qualField = qualGrp.add("edittext", undefined, "10");
        qualField.characters = 4;

        var preserveStructure = optPanel.add("checkbox", undefined, "Preserve folder structure");
        preserveStructure.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Process", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        dstBtn.onClick = function () { var f = Folder.selectDialog("Destination"); if (f) dstField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var srcRoot = new Folder(srcField.text);
        var dstRoot = new Folder(dstField.text);
        if (!srcRoot.exists) { alert("Source folder not found."); return; }
        if (!dstRoot.exists && !dstRoot.create()) { alert("Could not create output folder:\n" + dstRoot.fsName); return; }

        var doResize = resizeChk.value;
        var maxDim = parseInt(maxDimField.text, 10);
        var doConvert = convertChk.value;
        var doSharpen = sharpenChk.value;
        var outputFmt = fmtDrop.selection.text;
        var jpgQual = parseInt(qualField.text, 10);
        var keepStructure = preserveStructure.value;

        if (doResize && (isNaN(maxDim) || maxDim < 1)) { alert("Enter a valid max dimension (px)."); return; }
        if (isNaN(jpgQual) || jpgQual < 0) jpgQual = 10;
        if (jpgQual > 12) jpgQual = 12;

        var stats = { processed: 0, errors: 0, skipped: 0 };
        processFolder(srcRoot, srcRoot, dstRoot, keepStructure, doResize, maxDim,
                       doConvert, doSharpen, outputFmt, jpgQual, stats);

        alert("Processing complete.\nProcessed: " + stats.processed +
              "\nErrors: " + stats.errors +
              "\nSkipped: " + stats.skipped);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function processFolder(currentFolder, srcRoot, dstRoot, keepStructure,
                            doResize, maxDim, doConvert, doSharpen, outputFmt, jpgQual, stats) {
        var items = currentFolder.getFiles();
        // No RAW formats: app.open on RAW files blocks on the Camera Raw dialog.
        var imgPattern = /\.(jpe?g|png|tiff?|psd|bmp|gif)$/i;

        var relativePath = "";
        if (keepStructure) {
            var curFull = currentFolder.fullName;
            var rootFull = srcRoot.fullName;
            // Only strip srcRoot when it is a genuine leading prefix; otherwise
            // (e.g. a name that merely contains rootFull elsewhere) keep empty.
            if (curFull.indexOf(rootFull) === 0) {
                relativePath = curFull.slice(rootFull.length);
            }
        }

        var outputDir = keepStructure ? new Folder(dstRoot.fullName + relativePath) : dstRoot;
        if (!outputDir.exists && !outputDir.create()) {
            // Cannot write this branch of the tree; count it and stop descending here.
            stats.errors++;
            return;
        }

        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof Folder) {
                // Skip the destination root (and anything inside it) so the recursion
                // never re-processes its own outputs when it lives inside the source tree.
                if (items[i].fullName === dstRoot.fullName ||
                    items[i].fullName.indexOf(dstRoot.fullName + "/") === 0) {
                    continue;
                }
                processFolder(items[i], srcRoot, dstRoot, keepStructure,
                              doResize, maxDim, doConvert, doSharpen, outputFmt, jpgQual, stats);
            } else if (items[i] instanceof File && imgPattern.test(items[i].name)) {
                var doc = null;
                try {
                    doc = app.open(items[i]);

                    if (doConvert && doc.mode === DocumentMode.CMYK) {
                        doc.changeMode(ChangeMode.RGB);
                    }

                    if (doConvert) {
                        try {
                            doc.convertProfile("sRGB IEC61966-2.1", Intent.RELATIVECOLORIMETRIC, true, true);
                        } catch (profileErr) {
                            // Profile may already be sRGB or not available
                        }
                    }

                    if (doResize) {
                        var w = doc.width.as("px");
                        var h = doc.height.as("px");
                        if (w > maxDim || h > maxDim) {
                            if (w >= h) {
                                doc.resizeImage(UnitValue(maxDim, "px"), null, doc.resolution, ResampleMethod.BICUBICAUTOMATIC);
                            } else {
                                doc.resizeImage(null, UnitValue(maxDim, "px"), doc.resolution, ResampleMethod.BICUBICAUTOMATIC);
                            }
                        }
                    }

                    if (doSharpen) {
                        doc.flatten(); // flatten() returns void — do not assign it to activeLayer
                        doc.activeLayer.applyUnSharpMask(80, 1.0, 0);
                    }

                    var baseName = doc.name.replace(/\.[^.]+$/, "");
                    saveOutput(doc, outputDir, baseName, outputFmt, jpgQual);
                    doc.close(SaveOptions.DONOTSAVECHANGES);
                    doc = null;
                    stats.processed++;
                } catch (fileErr) {
                    stats.errors++;
                    try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
                }
            } else {
                stats.skipped++;
            }
        }
    }

    function saveOutput(doc, folder, name, format, quality) {
        var outFile, opts;
        if (doc.layers.length > 1) doc.flatten();

        switch (format) {
            case "JPEG":
                outFile = new File(folder.fsName + "/" + name + ".jpg");
                opts = new JPEGSaveOptions();
                opts.quality = quality;
                opts.embedColorProfile = true;
                break;
            case "PNG":
                outFile = new File(folder.fsName + "/" + name + ".png");
                opts = new PNGSaveOptions();
                opts.compression = 6;
                break;
            case "TIFF":
                outFile = new File(folder.fsName + "/" + name + ".tif");
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                opts.embedColorProfile = true;
                break;
        }
        outFile = uniqueFile(outFile); // avoid silently overwriting same-named files (esp. when not preserving structure)
        doc.saveAs(outFile, opts, true);
    }

    function uniqueFile(file) {
        if (!file.exists) return file;
        var dir = file.parent.fsName;
        var name = decodeURI(file.name);
        var dot = name.lastIndexOf(".");
        var base = dot >= 0 ? name.substring(0, dot) : name;
        var ext = dot >= 0 ? name.substring(dot) : "";
        var n = 1, candidate;
        do {
            candidate = new File(dir + "/" + base + "_" + n + ext);
            n++;
        } while (candidate.exists && n < 10000);
        return candidate;
    }
})();
