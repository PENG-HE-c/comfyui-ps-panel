/*
 * BatchNoiseReduction.jsx
 * Applies noise reduction to all images in a folder using
 * Dust & Scratches or Median filters.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Noise Reduction");

        var srcPanel = dlg.add("panel", undefined, "Source Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var outPanel = dlg.add("panel", undefined, "Output Folder");
        outPanel.orientation = "row";
        var outField = outPanel.add("edittext", undefined, "");
        outField.characters = 35;
        var outBtn = outPanel.add("button", undefined, "Browse...");

        var methodPanel = dlg.add("panel", undefined, "Method");
        methodPanel.orientation = "column";
        methodPanel.alignChildren = ["left", "center"];
        var methodDrop = methodPanel.add("dropdownlist", undefined, [
            "Dust & Scratches",
            "Median Filter",
            "Gaussian Blur (light)",
            "Smart Blur"
        ]);
        methodDrop.selection = 0;

        var settingsPanel = dlg.add("panel", undefined, "Settings");
        settingsPanel.orientation = "column";
        settingsPanel.alignChildren = ["left", "center"];
        var radGrp = settingsPanel.add("group");
        radGrp.add("statictext", undefined, "Radius:");
        var radField = radGrp.add("edittext", undefined, "2");
        radField.characters = 5;
        var threshGrp = settingsPanel.add("group");
        threshGrp.add("statictext", undefined, "Threshold:");
        var threshField = threshGrp.add("edittext", undefined, "10");
        threshField.characters = 5;

        var preserveChk = dlg.add("checkbox", undefined, "Preserve details (apply to duplicate layer at reduced opacity)");
        preserveChk.value = true;

        var opGrp = dlg.add("group");
        opGrp.add("statictext", undefined, "Effect opacity (%):");
        var opField = opGrp.add("edittext", undefined, "70");
        opField.characters = 5;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Process", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        var outputDir = new Folder(outField.text);
        if (!sourceDir.exists) { alert("Source not found."); return; }
        if (!outputDir.exists && !outputDir.create()) { alert("Could not create output folder:\n" + outputDir.fsName); return; }

        var method = methodDrop.selection.index;
        var radius = parseInt(radField.text, 10);
        var threshold = parseInt(threshField.text, 10);
        var preserveDetails = preserveChk.value;
        var effectOpacity = parseInt(opField.text, 10);
        if (isNaN(radius)) radius = 2;
        if (radius < 1) radius = 1;
        if (radius > 100) radius = 100;
        if (isNaN(threshold)) threshold = 10;
        if (threshold < 0) threshold = 0;
        if (threshold > 255) threshold = 255;
        if (method === 3) {
            // Smart Blur's threshold range is 0.1-100 (the 0-255 range applies to Dust & Scratches).
            if (threshold < 0.1) threshold = 0.1;
            if (threshold > 100) threshold = 100;
        }
        if (isNaN(effectOpacity)) effectOpacity = 70;
        if (effectOpacity < 1) effectOpacity = 1;
        if (effectOpacity > 100) effectOpacity = 100;

        var files = getImages(sourceDir);
        var processed = 0;
        var errors = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                if (doc.mode === DocumentMode.BITMAP) { doc.changeMode(ChangeMode.GRAYSCALE); }
                if (doc.mode === DocumentMode.GRAYSCALE || doc.mode === DocumentMode.INDEXEDCOLOR || doc.mode === DocumentMode.CMYK || doc.mode === DocumentMode.LAB) { doc.changeMode(ChangeMode.RGB); }
                // Smart Blur is unavailable above 8 bits/channel.
                if (method === 3 && doc.bitsPerChannel !== BitsPerChannelType.EIGHT) doc.bitsPerChannel = BitsPerChannelType.EIGHT;
                doc.flatten();

                var targetLayer = doc.activeLayer;
                if (preserveDetails) {
                    targetLayer = doc.activeLayer.duplicate();
                    targetLayer.name = "Noise Reduction";
                    targetLayer.opacity = effectOpacity;
                    doc.activeLayer = targetLayer;
                }

                switch (method) {
                    case 0: targetLayer.applyDustAndScratches(radius, threshold); break;
                    case 1: targetLayer.applyMedianNoise(radius); break;
                    case 2: targetLayer.applyGaussianBlur(radius * 0.5); break;
                    case 3: targetLayer.applySmartBlur(radius, threshold, SmartBlurQuality.HIGH, SmartBlurMode.NORMAL); break;
                }

                if (preserveDetails) doc.flatten();

                var baseName = doc.name.replace(/\.[^.]+$/, "");
                // Avoid silently overwriting when two sources share a base name.
                var outFile = uniqueFile(outputDir.fsName, baseName, "jpg");
                var jpgOpts = new JPEGSaveOptions();
                jpgOpts.quality = 10;
                doc.saveAs(outFile, jpgOpts, true);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Noise reduction applied to " + processed + " images.\nErrors/skipped: " + errors);

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getImages(folder) {
        var items = folder.getFiles();
        var result = [];
        var pattern = /\.(jpe?g|png|tiff?|psd|bmp)$/i;
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof File && pattern.test(items[i].name)) result.push(items[i]);
        }
        return result;
    }

    function uniqueFile(dirPath, baseName, ext) {
        var f = new File(dirPath + "/" + baseName + "." + ext);
        var n = 1;
        while (f.exists) {
            f = new File(dirPath + "/" + baseName + "_" + n + "." + ext);
            n++;
        }
        return f;
    }
})();
