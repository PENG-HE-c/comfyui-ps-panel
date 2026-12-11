/*
 * BatchAutoLevels.jsx
 * Applies automatic tonal correction to all images in a folder.
 * Offers Auto Levels, Auto Contrast, Auto Color, and custom adjustments.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Auto Correction");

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

        var corrPanel = dlg.add("panel", undefined, "Corrections to Apply");
        corrPanel.orientation = "column";
        corrPanel.alignChildren = ["left", "center"];
        var autoLevels = corrPanel.add("checkbox", undefined, "Auto Levels");
        autoLevels.value = true;
        var autoContrast = corrPanel.add("checkbox", undefined, "Auto Contrast");
        autoContrast.value = false;
        var autoColor = corrPanel.add("checkbox", undefined, "Auto Color");
        autoColor.value = false;
        var sharpen = corrPanel.add("checkbox", undefined, "Sharpen (Unsharp Mask)");
        sharpen.value = false;

        var sharpPanel = dlg.add("panel", undefined, "Sharpen Settings");
        sharpPanel.orientation = "row";
        sharpPanel.add("statictext", undefined, "Amount:");
        var sharpAmount = sharpPanel.add("edittext", undefined, "80");
        sharpAmount.characters = 4;
        sharpPanel.add("statictext", undefined, "Radius:");
        var sharpRadius = sharpPanel.add("edittext", undefined, "1.0");
        sharpRadius.characters = 4;

        var fmtPanel = dlg.add("panel", undefined, "Save As");
        fmtPanel.orientation = "row";
        var fmtDrop = fmtPanel.add("dropdownlist", undefined, ["JPEG", "PNG", "TIFF"]);
        fmtDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Process", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        var outputDir = new Folder(outField.text);
        if (!sourceDir.exists) { alert("Source not found."); return; }
        if (!outputDir.exists && !outputDir.create()) {
            alert("Could not create output folder:\n" + outputDir.fsName);
            return;
        }

        var doAutoLevels = autoLevels.value;
        var doAutoContrast = autoContrast.value;
        var doAutoColor = autoColor.value;
        var doSharpen = sharpen.value;
        var sharpAmt = parseInt(sharpAmount.text, 10);
        var sharpRad = parseFloat(sharpRadius.text);
        if (isNaN(sharpAmt)) sharpAmt = 80;
        if (sharpAmt < 1) sharpAmt = 1;
        if (sharpAmt > 500) sharpAmt = 500;
        if (isNaN(sharpRad)) sharpRad = 1.0;
        if (sharpRad < 0.1) sharpRad = 0.1;
        if (sharpRad > 250) sharpRad = 250;
        var saveFormat = fmtDrop.selection.text;

        var files = getImages(sourceDir);
        var processed = 0;
        var errors = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                if (doc.mode === DocumentMode.BITMAP) { doc.changeMode(ChangeMode.GRAYSCALE); }
                if (doc.mode === DocumentMode.GRAYSCALE || doc.mode === DocumentMode.INDEXEDCOLOR || doc.mode === DocumentMode.CMYK || doc.mode === DocumentMode.LAB) { doc.changeMode(ChangeMode.RGB); }
                doc.flatten();
                var layer = doc.activeLayer;

                if (doAutoLevels) layer.autoLevels();
                if (doAutoContrast) layer.autoContrast();
                if (doAutoColor) {
                    // Auto Color via Action Manager: "AuCo" is a boolean key on
                    // the Levels ("Lvls") event, not an event of its own. A
                    // failure falls through to the per-file error counter.
                    var acDesc = new ActionDescriptor();
                    acDesc.putBoolean(app.charIDToTypeID("AuCo"), true);
                    app.executeAction(app.charIDToTypeID("Lvls"), acDesc, DialogModes.NO);
                }
                if (doSharpen) layer.applyUnSharpMask(sharpAmt, sharpRad, 0);

                var baseName = doc.name.replace(/\.[^.]+$/, "");
                saveOutput(doc, outputDir, baseName, saveFormat);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        alert("Processed " + processed + " images.\nErrors/skipped: " + errors);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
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

    function saveOutput(doc, folder, name, format) {
        var outFile, opts;
        switch (format) {
            case "JPEG":
                outFile = uniqueFile(folder.fsName, name, "jpg");
                opts = new JPEGSaveOptions();
                opts.quality = 10;
                opts.embedColorProfile = true;
                break;
            case "PNG":
                outFile = uniqueFile(folder.fsName, name, "png");
                opts = new PNGSaveOptions();
                break;
            case "TIFF":
                outFile = uniqueFile(folder.fsName, name, "tif");
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                break;
            default:
                throw new Error("Unknown format: " + format);
        }
        doc.saveAs(outFile, opts, true);
    }

    function uniqueFile(dirPath, baseName, ext) {
        // Sources with the same base name (a.jpg + a.png) would otherwise
        // collapse into a single output file.
        var f = new File(dirPath + "/" + baseName + "." + ext);
        var n = 1;
        while (f.exists) {
            f = new File(dirPath + "/" + baseName + "_" + n + "." + ext);
            n++;
        }
        return f;
    }
})();
