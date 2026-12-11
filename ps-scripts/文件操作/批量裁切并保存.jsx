/*
 * BatchTrimAndSave.jsx
 * Trims transparent or solid-color borders from all images in a folder.
 * Useful for cleaning up scanned images or removing excess canvas.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Trim & Save");

        var srcPanel = dlg.add("panel", undefined, "Source Folder");
        srcPanel.orientation = "row";
        var srcField = srcPanel.add("edittext", undefined, "");
        srcField.characters = 35;
        var srcBtn = srcPanel.add("button", undefined, "Browse...");

        var outPanel = dlg.add("panel", undefined, "Output Folder (leave blank for same)");
        outPanel.orientation = "row";
        var outField = outPanel.add("edittext", undefined, "");
        outField.characters = 35;
        var outBtn = outPanel.add("button", undefined, "Browse...");

        var trimPanel = dlg.add("panel", undefined, "Trim Settings");
        trimPanel.orientation = "column";
        trimPanel.alignChildren = ["left", "center"];
        var trimTypeGrp = trimPanel.add("group");
        trimTypeGrp.add("statictext", undefined, "Trim based on:");
        var trimDropdown = trimTypeGrp.add("dropdownlist", undefined, [
            "Transparent Pixels",
            "Top Left Pixel Color",
            "Bottom Right Pixel Color"
        ]);
        trimDropdown.selection = 0;

        var sidesGrp = trimPanel.add("group");
        var trimTop = sidesGrp.add("checkbox", undefined, "Top");
        trimTop.value = true;
        var trimLeft = sidesGrp.add("checkbox", undefined, "Left");
        trimLeft.value = true;
        var trimBottom = sidesGrp.add("checkbox", undefined, "Bottom");
        trimBottom.value = true;
        var trimRight = sidesGrp.add("checkbox", undefined, "Right");
        trimRight.value = true;

        var savePanel = dlg.add("panel", undefined, "Save As");
        savePanel.orientation = "row";
        var saveDropdown = savePanel.add("dropdownlist", undefined, ["JPEG", "PNG", "TIFF", "PSD"]);
        saveDropdown.selection = 1;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Trim", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        outBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) outField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var sourceDir = new Folder(srcField.text);
        var outputDir = outField.text ? new Folder(outField.text) : sourceDir;
        if (!sourceDir.exists) { alert("Source folder not found."); return; }
        if (!outputDir.exists && !outputDir.create()) { alert("Could not create output folder:\n" + outputDir.fsName); return; }

        var trimTypes = [TrimType.TRANSPARENT, TrimType.TOPLEFT, TrimType.BOTTOMRIGHT];
        var selectedTrimType = trimTypes[trimDropdown.selection.index];
        var tTop = trimTop.value;
        var tLeft = trimLeft.value;
        var tBottom = trimBottom.value;
        var tRight = trimRight.value;
        var outputFormat = saveDropdown.selection.text;

        var files = getImages(sourceDir);
        var count = 0;
        var errors = 0;

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                if (tTop || tLeft || tBottom || tRight) {
                    doc.trim(selectedTrimType, tTop, tLeft, tBottom, tRight);
                }
                saveFile(doc, outputDir, outputFormat);
                doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                count++;
            } catch (err) {
                errors++;
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            }
        }

        var msg = "Trimmed " + count + " images.";
        if (errors > 0) {
            msg += "\n" + errors + " failed.\nNote: trimming transparent pixels fails on images without transparency (e.g. JPEGs).";
        }
        alert(msg);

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

    function saveFile(doc, folder, format) {
        var baseName = doc.name.replace(/\.[^.]+$/, "");
        var outFile, opts, ext;

        switch (format) {
            case "JPEG":
                ext = "jpg";
                outFile = new File(folder.fsName + "/" + baseName + ".jpg");
                opts = new JPEGSaveOptions();
                opts.quality = 10;
                doc.flatten();
                break;
            case "PNG":
                ext = "png";
                outFile = new File(folder.fsName + "/" + baseName + ".png");
                opts = new PNGSaveOptions();
                opts.compression = 6;
                break;
            case "TIFF":
                ext = "tif";
                outFile = new File(folder.fsName + "/" + baseName + ".tif");
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                break;
            case "PSD":
                ext = "psd";
                outFile = new File(folder.fsName + "/" + baseName + ".psd");
                opts = new PhotoshopSaveOptions();
                opts.layers = true;
                break;
        }

        // Never overwrite the original when output folder == source folder and the
        // target path resolves to the same file — save under a uniquified name instead.
        var srcPath = null;
        try { srcPath = doc.fullName ? doc.fullName.fsName : null; } catch (ePath) { srcPath = null; }
        if (srcPath !== null && srcPath === outFile.fsName) {
            outFile = uniqueFile(folder.fsName, baseName, ext);
        }

        doc.saveAs(outFile, opts, true);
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
