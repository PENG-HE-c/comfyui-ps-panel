/*
 * BatchApplyAction.jsx
 * Applies a Photoshop Action to all images in a folder.
 * More flexible than File > Automate > Batch with better error handling.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var dlg = new Window("dialog", "Batch Apply Action");

        var folderPanel = dlg.add("panel", undefined, "Folders");
        folderPanel.orientation = "column";
        folderPanel.alignChildren = ["fill", "center"];

        var srcGrp = folderPanel.add("group");
        srcGrp.add("statictext", undefined, "Source:");
        var srcField = srcGrp.add("edittext", undefined, "");
        srcField.characters = 30;
        var srcBtn = srcGrp.add("button", undefined, "...");

        var dstGrp = folderPanel.add("group");
        dstGrp.add("statictext", undefined, "Save to:");
        var dstField = dstGrp.add("edittext", undefined, "");
        dstField.characters = 30;
        var dstBtn = dstGrp.add("button", undefined, "...");

        var actionPanel = dlg.add("panel", undefined, "Action");
        actionPanel.orientation = "column";
        actionPanel.alignChildren = ["left", "center"];

        var setGrp = actionPanel.add("group");
        setGrp.add("statictext", undefined, "Action Set:");
        var setField = setGrp.add("edittext", undefined, "Default Actions");
        setField.characters = 25;

        var actGrp = actionPanel.add("group");
        actGrp.add("statictext", undefined, "Action Name:");
        var actField = actGrp.add("edittext", undefined, "");
        actField.characters = 25;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];
        var fmtGrp = optPanel.add("group");
        fmtGrp.add("statictext", undefined, "Save as:");
        var fmtDrop = fmtGrp.add("dropdownlist", undefined, ["JPEG", "PNG", "TIFF", "PSD", "Same as source"]);
        fmtDrop.selection = 0;
        var closeAfter = optPanel.add("checkbox", undefined, "Close files after processing");
        closeAfter.value = true;
        var stopOnError = optPanel.add("checkbox", undefined, "Stop on first error");
        stopOnError.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Run", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        srcBtn.onClick = function () { var f = Folder.selectDialog("Source"); if (f) srcField.text = f.fsName; };
        dstBtn.onClick = function () { var f = Folder.selectDialog("Destination"); if (f) dstField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var srcDir = new Folder(srcField.text);
        var dstDir = new Folder(dstField.text);
        if (!srcDir.exists) { alert("Source folder not found."); return; }
        if (!dstDir.exists && !dstDir.create()) { alert("Could not create output folder:\n" + dstDir.fsName); return; }

        var actionSetName = setField.text;
        var actionName = actField.text;
        var saveFormat = fmtDrop.selection.text;
        var shouldClose = closeAfter.value;
        var haltOnError = stopOnError.value;

        if (!actionName) { alert("Please enter an action name."); return; }

        if (saveFormat === "Same as source" && dstDir.fsName === srcDir.fsName) {
            alert("Destination must differ from source when saving in the original format — the script never overwrites originals.");
            return;
        }

        var files = getImages(srcDir);
        var processed = 0;
        var errors = [];

        for (var i = 0; i < files.length; i++) {
            var doc = null;
            try {
                doc = app.open(files[i]);
                app.doAction(actionName, actionSetName);

                if (saveFormat !== "Same as source") {
                    saveDocument(doc, dstDir, saveFormat);
                } else {
                    saveSameAsSource(doc, dstDir);
                }

                if (shouldClose) doc.close(SaveOptions.DONOTSAVECHANGES);
                doc = null;
                processed++;
            } catch (err) {
                errors.push(files[i].name + ": " + err.message);
                try { if (doc) doc.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
                if (haltOnError) break;
            }
        }

        var msg = "Processed: " + processed + " of " + files.length + " files.";
        if (errors.length > 0) {
            msg += "\n\nErrors (" + errors.length + "):\n" + errors.slice(0, 10).join("\n");
            if (errors.length > 10) msg += "\n... and " + (errors.length - 10) + " more.";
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
        var pattern = /\.(jpe?g|png|tiff?|psd|bmp|gif)$/i;
        for (var i = 0; i < items.length; i++) {
            if (items[i] instanceof File && pattern.test(items[i].name)) result.push(items[i]);
        }
        return result;
    }

    function saveSameAsSource(doc, folder) {
        var outFile = new File(folder.fsName + "/" + doc.name);

        // Skip when destination resolves to the same file as the source.
        var srcPath = null;
        try { srcPath = doc.fullName ? doc.fullName.fsName : null; } catch (ePath) { srcPath = null; }
        if (srcPath !== null && srcPath === outFile.fsName) {
            return;
        }

        var m = doc.name.match(/\.([^.]+)$/);
        var ext = m ? m[1].toLowerCase() : "";
        var opts;
        if (ext === "jpg" || ext === "jpeg") {
            opts = new JPEGSaveOptions();
            opts.quality = 10;
            opts.embedColorProfile = true;
        } else if (ext === "png") {
            opts = new PNGSaveOptions();
            opts.compression = 6;
            opts.interlaced = false;
        } else if (ext === "tif" || ext === "tiff") {
            opts = new TiffSaveOptions();
            opts.imageCompression = TIFFEncoding.TIFFLZW;
            opts.embedColorProfile = true;
        } else if (ext === "psd") {
            opts = new PhotoshopSaveOptions();
            opts.layers = true;
            opts.embedColorProfile = true;
        } else if (ext === "bmp") {
            opts = new BMPSaveOptions();
            opts.depth = BMPDepthType.TWENTYFOUR;
        } else if (ext === "gif") {
            opts = new GIFSaveOptions();
        } else {
            // Unknown extension: fall back to PSD options to preserve data.
            opts = new PhotoshopSaveOptions();
            opts.layers = true;
            opts.embedColorProfile = true;
        }

        doc.saveAs(outFile, opts, true);
    }

    function saveDocument(doc, folder, format) {
        var baseName = doc.name.replace(/\.[^.]+$/, "");
        var outFile, opts;
        switch (format) {
            case "JPEG":
                outFile = new File(folder.fsName + "/" + baseName + ".jpg");
                opts = new JPEGSaveOptions();
                opts.quality = 10;
                doc.flatten();
                break;
            case "PNG":
                outFile = new File(folder.fsName + "/" + baseName + ".png");
                opts = new PNGSaveOptions();
                break;
            case "TIFF":
                outFile = new File(folder.fsName + "/" + baseName + ".tif");
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                break;
            case "PSD":
                outFile = new File(folder.fsName + "/" + baseName + ".psd");
                opts = new PhotoshopSaveOptions();
                opts.layers = true;
                break;
        }
        doc.saveAs(outFile, opts, true);
    }
})();
