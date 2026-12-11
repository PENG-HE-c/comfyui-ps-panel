/*
 * SaveForWebPresets.jsx
 * Quick Save for Web with preset configurations.
 * One-click export for common web optimization scenarios.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var doc = app.activeDocument;

        var dlg = new Window("dialog", "Save for Web - Presets");

        var presetPanel = dlg.add("panel", undefined, "Select Preset");
        presetPanel.orientation = "column";
        presetPanel.alignChildren = ["left", "center"];

        var presetDrop = presetPanel.add("dropdownlist", undefined, [
            "JPEG High Quality (Q80, max 2048px)",
            "JPEG Medium Quality (Q60, max 1600px)",
            "JPEG Low Quality (Q40, max 1200px)",
            "JPEG Thumbnail (Q70, max 400px)",
            "PNG-24 Transparent",
            "PNG-24 Optimized (max 2048px)",
            "PNG-8 (256 colors, smallest)",
            "GIF (256 colors)",
            "Social Media (JPEG Q85, 1200x630)",
            "Email Header (JPEG Q75, 600x200)"
        ]);
        presetDrop.selection = 0;

        var destPanel = dlg.add("panel", undefined, "Save Location");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined, (function () { try { return doc.path.fsName; } catch (e) { return Folder.desktop.fsName; } })());
        destField.characters = 35;
        var destBtn = destPanel.add("button", undefined, "...");

        var namePanel = dlg.add("panel", undefined, "Filename");
        var nameField = namePanel.add("edittext", undefined, doc.name.replace(/\.[^.]+$/, ""));
        nameField.characters = 30;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Save", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Save to"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var presetIdx = presetDrop.selection.index;
        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();
        var baseName = nameField.text;

        var tempDoc = doc.duplicate(baseName + "_web");

        var ext, sfwOpts;

        // Flatten only in the JPEG branches: flatten() fills transparency with
        // white, which would make the PNG-8/PNG-24/GIF transparency presets
        // export opaque. Save for Web composites layers itself.
        switch (presetIdx) {
            case 0: // JPEG High
                tempDoc.flatten();
                constrainSize(tempDoc, 2048);
                ext = ".jpg";
                sfwOpts = makeJpegSFW(80);
                break;
            case 1: // JPEG Medium
                tempDoc.flatten();
                constrainSize(tempDoc, 1600);
                ext = ".jpg";
                sfwOpts = makeJpegSFW(60);
                break;
            case 2: // JPEG Low
                tempDoc.flatten();
                constrainSize(tempDoc, 1200);
                ext = ".jpg";
                sfwOpts = makeJpegSFW(40);
                break;
            case 3: // Thumbnail
                tempDoc.flatten();
                constrainSize(tempDoc, 400);
                ext = ".jpg";
                sfwOpts = makeJpegSFW(70);
                break;
            case 4: // PNG-24 Transparent
                ext = ".png";
                sfwOpts = makePng24SFW(true);
                break;
            case 5: // PNG-24 Optimized
                constrainSize(tempDoc, 2048);
                ext = ".png";
                sfwOpts = makePng24SFW(false);
                break;
            case 6: // PNG-8
                ext = ".png";
                sfwOpts = makePng8SFW();
                break;
            case 7: // GIF
                ext = ".gif";
                sfwOpts = makeGifSFW();
                break;
            case 8: // Social Media
                tempDoc.flatten();
                cropToAspect(tempDoc, 1200, 630);
                ext = ".jpg";
                sfwOpts = makeJpegSFW(85);
                break;
            case 9: // Email Header
                tempDoc.flatten();
                cropToAspect(tempDoc, 600, 200);
                ext = ".jpg";
                sfwOpts = makeJpegSFW(75);
                break;
        }

        var outFile = new File(outputDir.fsName + "/" + baseName + ext);
        tempDoc.exportDocument(outFile, ExportType.SAVEFORWEB, sfwOpts);
        tempDoc.close(SaveOptions.DONOTSAVECHANGES);

        alert("Saved: " + outFile.fsName);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function constrainSize(doc, maxDim) {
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

    function cropToAspect(doc, targetW, targetH) {
        var w = doc.width.as("px");
        var h = doc.height.as("px");
        var targetRatio = targetW / targetH;
        var currentRatio = w / h;

        if (currentRatio > targetRatio) {
            var newW = h * targetRatio;
            // Guard against degenerate crops (a tiny / extreme-aspect source can
            // round the crop dimension below 1px, which crop() rejects).
            if (newW < 1) newW = 1;
            var cropLeft = (w - newW) / 2;
            if (cropLeft < 0) cropLeft = 0;
            doc.crop([UnitValue(cropLeft, "px"), UnitValue(0, "px"),
                       UnitValue(cropLeft + newW, "px"), UnitValue(h, "px")]);
        } else {
            var newH = w / targetRatio;
            if (newH < 1) newH = 1;
            var cropTop = (h - newH) / 2;
            if (cropTop < 0) cropTop = 0;
            doc.crop([UnitValue(0, "px"), UnitValue(cropTop, "px"),
                       UnitValue(w, "px"), UnitValue(cropTop + newH, "px")]);
        }
        doc.resizeImage(UnitValue(targetW, "px"), UnitValue(targetH, "px"),
                         72, ResampleMethod.BICUBICAUTOMATIC);
    }

    function makeJpegSFW(quality) {
        var opts = new ExportOptionsSaveForWeb();
        opts.format = SaveDocumentType.JPEG;
        opts.quality = quality;
        opts.optimized = true;
        opts.includeProfile = false;
        return opts;
    }

    function makePng24SFW(transparent) {
        var opts = new ExportOptionsSaveForWeb();
        opts.format = SaveDocumentType.PNG;
        opts.PNG8 = false;
        opts.transparency = transparent;
        opts.interlaced = false;
        return opts;
    }

    function makePng8SFW() {
        var opts = new ExportOptionsSaveForWeb();
        opts.format = SaveDocumentType.PNG;
        opts.PNG8 = true;
        opts.colors = 256;
        opts.colorReduction = ColorReductionType.ADAPTIVE;
        opts.dither = Dither.DIFFUSION;
        opts.ditherAmount = 100;
        opts.transparency = true;
        return opts;
    }

    function makeGifSFW() {
        var opts = new ExportOptionsSaveForWeb();
        opts.format = SaveDocumentType.COMPUSERVEGIF;
        opts.colors = 256;
        opts.colorReduction = ColorReductionType.ADAPTIVE;
        opts.dither = Dither.DIFFUSION;
        opts.ditherAmount = 100;
        opts.transparency = true;
        return opts;
    }
})();
