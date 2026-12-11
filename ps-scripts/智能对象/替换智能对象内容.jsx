/*
 * ReplaceSmartObjectContent.jsx
 * Batch replaces smart object contents with images from a folder.
 * Perfect for mockup templates and batch personalization.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        // Find smart object layers
        var smartLayers = [];
        findSmartObjects(doc, smartLayers);

        if (smartLayers.length === 0) { alert("No Smart Object layers found."); return; }

        var dlg = new Window("dialog", "Replace Smart Object Content");

        var soPanel = dlg.add("panel", undefined, "Smart Objects");
        var soDrop = soPanel.add("dropdownlist", undefined, []);
        for (var i = 0; i < smartLayers.length; i++) {
            soDrop.add("item", smartLayers[i].name);
        }
        soDrop.selection = 0;

        var modePanel = dlg.add("panel", undefined, "Replacement Mode");
        modePanel.orientation = "column";
        modePanel.alignChildren = ["left", "center"];
        var singleRadio = modePanel.add("radiobutton", undefined, "Replace with single file");
        var batchRadio = modePanel.add("radiobutton", undefined, "Batch: replace and save for each file in folder");
        singleRadio.value = true;

        var filePanel = dlg.add("panel", undefined, "Source");
        filePanel.orientation = "row";
        var fileField = filePanel.add("edittext", undefined, "");
        fileField.characters = 35;
        var fileBtn = filePanel.add("button", undefined, "Browse...");

        var outPanel = dlg.add("panel", undefined, "Batch Output Folder");
        outPanel.orientation = "row";
        var outField = outPanel.add("edittext", undefined, Folder.desktop.fsName);
        outField.characters = 35;
        var outBtn = outPanel.add("button", undefined, "...");
        outPanel.enabled = false;

        batchRadio.onClick = function () { outPanel.enabled = true; };
        singleRadio.onClick = function () { outPanel.enabled = false; };

        fileBtn.onClick = function () {
            if (singleRadio.value) {
                var f = File.openDialog("Select replacement image");
                if (f) fileField.text = f.fsName;
            } else {
                var d = Folder.selectDialog("Select source folder");
                if (d) fileField.text = d.fsName;
            }
        };
        outBtn.onClick = function () {
            var d = Folder.selectDialog("Output folder");
            if (d) outField.text = d.fsName;
        };

        var fmtPanel = dlg.add("panel", undefined, "Save Format (batch)");
        fmtPanel.orientation = "row";
        var fmtDrop = fmtPanel.add("dropdownlist", undefined, ["JPEG", "PNG", "PSD"]);
        fmtDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Replace", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var targetLayer = smartLayers[soDrop.selection.index];
        var isBatch = batchRadio.value;
        var format = fmtDrop.selection.text;

        if (singleRadio.value) {
            var replFile = new File(fileField.text);
            if (!replFile.exists) { alert("File not found."); return; }

            doc.activeLayer = targetLayer;
            replaceSOContent(replFile);
            alert("Smart Object content replaced.");
        } else {
            var srcFolder = new Folder(fileField.text);
            var outFolder = new Folder(outField.text);
            if (!srcFolder.exists) { alert("Source folder not found."); return; }
            if (!outFolder.exists && !outFolder.create()) {
                alert("Could not create output folder:\n" + outFolder.fsName);
                return;
            }

            var imgPattern = /\.(jpe?g|png|tiff?|psd|psb|bmp|gif|webp)$/i;
            var files = srcFolder.getFiles();
            var imageFiles = [];
            for (var j = 0; j < files.length; j++) {
                if (files[j] instanceof File && imgPattern.test(files[j].name)) {
                    imageFiles.push(files[j]);
                }
            }

            var snapshot = doc.activeHistoryState; // so the template can be restored after the batch
            var count = 0;
            var restored = true;
            try {
                for (var k = 0; k < imageFiles.length; k++) {
                    doc.activeLayer = targetLayer;
                    replaceSOContent(imageFiles[k]);

                    var baseName = imageFiles[k].name.replace(/\.[^.]+$/, "");
                    var ext, opts;
                    switch (format) {
                        case "JPEG":
                            ext = "jpg";
                            opts = new JPEGSaveOptions();
                            opts.quality = 10;
                            break;
                        case "PNG":
                            ext = "png";
                            opts = new PNGSaveOptions();
                            break;
                        case "PSD":
                            ext = "psd";
                            opts = new PhotoshopSaveOptions();
                            opts.layers = true;
                            break;
                        default:
                            throw new Error("Unknown save format: " + format);
                    }
                    // Sources differing only by extension map to the same base name.
                    var outFile = uniqueFile(outFolder.fsName, baseName, ext);

                    var tempDoc = doc.duplicate(baseName);
                    try {
                        // Flatten only for JPEG: it white-fills transparency (breaking
                        // PNG alpha) and contradicts the PSD branch's layers=true.
                        if (format === "JPEG") tempDoc.flatten();
                        tempDoc.saveAs(outFile, opts, true);
                    } finally {
                        tempDoc.close(SaveOptions.DONOTSAVECHANGES);
                    }
                    count++;
                }
            } finally {
                // Restore the template (batch replaced the SO contents in place).
                // The snapshot is purged if the batch exceeds the history-states
                // limit — report honestly instead of claiming success.
                try { doc.activeHistoryState = snapshot; } catch (eHist) { restored = false; }
            }

            alert("Batch replacement complete.\nProcessed: " + count + " files.\n" +
                  (restored ? "Template restored."
                            : "WARNING: the template could NOT be restored (history limit exceeded) — it still shows the last replacement. Undo manually or close without saving."));
        }

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function findSmartObjects(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.SMARTOBJECT) {
                result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                findSmartObjects(lyr, result);
            }
        }
    }

    function replaceSOContent(newFile) {
        var desc = new ActionDescriptor();
        desc.putPath(app.charIDToTypeID("null"), newFile);
        app.executeAction(app.stringIDToTypeID("placedLayerReplaceContents"), desc, DialogModes.NO);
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
