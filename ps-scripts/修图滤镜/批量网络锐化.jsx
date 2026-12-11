/*
 * BatchSharpenForWeb.jsx
 * Applies optimized sharpening for web output to images in a folder.
 * Uses Unsharp Mask with web-optimized defaults.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Sharpen for Web");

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

        var sharpPanel = dlg.add("panel", undefined, "Sharpening Preset");
        var presetDrop = sharpPanel.add("dropdownlist", undefined, [
            "Light (web thumbnails) - 50%, 0.5px",
            "Medium (standard web) - 80%, 1.0px",
            "Strong (high-res web) - 120%, 1.5px",
            "Print-ready - 150%, 2.0px",
            "Custom"
        ]);
        presetDrop.selection = 1;

        var customPanel = dlg.add("panel", undefined, "Custom Settings");
        customPanel.orientation = "column";
        customPanel.alignChildren = ["left", "center"];
        var amtGrp = customPanel.add("group");
        amtGrp.add("statictext", undefined, "Amount (%):");
        var amtField = amtGrp.add("edittext", undefined, "80");
        amtField.characters = 5;
        var radGrp = customPanel.add("group");
        radGrp.add("statictext", undefined, "Radius (px):");
        var radField = radGrp.add("edittext", undefined, "1.0");
        radField.characters = 5;
        var threshGrp = customPanel.add("group");
        threshGrp.add("statictext", undefined, "Threshold:");
        var threshField = threshGrp.add("edittext", undefined, "0");
        threshField.characters = 5;

        var highPassChk = dlg.add("checkbox", undefined, "Use High Pass sharpening instead");
        highPassChk.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Sharpen", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        var outputDir = new Folder(outField.text);
        if (!sourceDir.exists) { alert("Source not found."); return; }
        if (!outputDir.exists && !outputDir.create()) { alert("Could not create output folder:\n" + outputDir.fsName); return; }

        var presets = [
            { amount: 50, radius: 0.5, threshold: 0 },
            { amount: 80, radius: 1.0, threshold: 0 },
            { amount: 120, radius: 1.5, threshold: 0 },
            { amount: 150, radius: 2.0, threshold: 0 },
            { amount: parseInt(amtField.text, 10), radius: parseFloat(radField.text), threshold: parseInt(threshField.text, 10) }
        ];
        var preset = presets[presetDrop.selection.index];
        if (isNaN(preset.amount)) preset.amount = 80;
        if (preset.amount < 1) preset.amount = 1;
        if (preset.amount > 500) preset.amount = 500;
        if (isNaN(preset.radius)) preset.radius = 1.0;
        if (preset.radius < 0.1) preset.radius = 0.1;
        if (preset.radius > 250) preset.radius = 250;
        if (isNaN(preset.threshold)) preset.threshold = 0;
        if (preset.threshold < 0) preset.threshold = 0;
        if (preset.threshold > 255) preset.threshold = 255;
        var useHighPass = highPassChk.value;

        var files = getImages(sourceDir);
        var processed = 0;
        var errors = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                if (doc.mode === DocumentMode.BITMAP) { doc.changeMode(ChangeMode.GRAYSCALE); }
                if (doc.mode === DocumentMode.GRAYSCALE || doc.mode === DocumentMode.INDEXEDCOLOR || doc.mode === DocumentMode.CMYK || doc.mode === DocumentMode.LAB || doc.mode === DocumentMode.DUOTONE || doc.mode === DocumentMode.MULTICHANNEL) { doc.changeMode(ChangeMode.RGB); }
                doc.flatten();

                if (useHighPass) {
                    // High Pass sharpening
                    var sharpLayer = doc.activeLayer.duplicate();
                    sharpLayer.name = "High Pass Sharpen";
                    sharpLayer.applyHighPass(preset.radius);
                    sharpLayer.blendMode = BlendMode.OVERLAY;
                    // High Pass strength is driven by radius + Overlay blend, not the USM
                    // "amount" preset; use full layer opacity so the effect is consistent.
                    sharpLayer.opacity = 100;
                    doc.flatten();
                } else {
                    doc.activeLayer.applyUnSharpMask(preset.amount, preset.radius, preset.threshold);
                }

                var baseName = doc.name.replace(/\.[^.]+$/, "");
                // Avoid silently overwriting when two sources share a base name.
                var outFile = uniqueFile(outputDir.fsName, baseName, "jpg");
                var jpgOpts = new JPEGSaveOptions();
                jpgOpts.quality = 10;
                jpgOpts.embedColorProfile = true;
                doc.saveAs(outFile, jpgOpts, true);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Sharpened " + processed + " images.\nErrors/skipped: " + errors);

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
