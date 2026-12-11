/*
 * ExportLayerComps.jsx
 * Exports each Layer Comp as a separate image file.
 * Supports JPEG, PNG, and PSD output formats.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedDialogMode = app.displayDialogs;

    try {
        app.displayDialogs = DialogModes.NO;

        if (doc.layerComps.length === 0) {
            alert("No Layer Comps found in this document.");
            return;
        }

        var dlg = new Window("dialog", "Export Layer Comps");
        dlg.add("statictext", undefined, "Found " + doc.layerComps.length + " Layer Comps.");

        var destPanel = dlg.add("panel", undefined, "Output Folder");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined,
            (function () { try { return doc.path.fsName; } catch (e) { return Folder.desktop.fsName; } })());
        destField.characters = 35;
        var destBtn = destPanel.add("button", undefined, "...");

        var fmtPanel = dlg.add("panel", undefined, "Format");
        var fmtDrop = fmtPanel.add("dropdownlist", undefined, ["JPEG", "PNG", "PSD"]);
        fmtDrop.selection = 0;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Export", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();
        var format = fmtDrop.selection.text;
        var baseName = doc.name.replace(/\.[^.]+$/, "");
        var exported = 0;
        var usedNames = {}; // track sanitized names to avoid overwrites

        // Snapshot the history state so the document's current comp state can
        // be restored in finally, even if an export throws mid-loop.
        var savedState = doc.activeHistoryState;

        for (var i = 0; i < doc.layerComps.length; i++) {
            var comp = doc.layerComps[i];
            comp.apply();

            var compName = comp.name.replace(/[\/\\:*?"<>|]/g, "_");
            // Two comps can sanitize to the same name (e.g. "a/b" and "a:b");
            // append an index so the second does not overwrite the first.
            var nameKey = compName.toLowerCase();
            if (usedNames[nameKey]) {
                usedNames[nameKey]++;
                compName = compName + "_" + usedNames[nameKey];
            } else {
                usedNames[nameKey] = 1;
            }

            var tempDoc = doc.duplicate(compName);
            // Flatten only for JPEG: flatten() fills transparency with white
            // (killing PNG alpha) and would strip layers from PSD output.
            if (format === "JPEG") tempDoc.flatten();

            var outFile, opts;
            switch (format) {
                case "JPEG":
                    outFile = new File(outputDir.fsName + "/" + baseName + "_" + compName + ".jpg");
                    opts = new JPEGSaveOptions();
                    opts.quality = 10;
                    break;
                case "PNG":
                    outFile = new File(outputDir.fsName + "/" + baseName + "_" + compName + ".png");
                    opts = new PNGSaveOptions();
                    break;
                case "PSD":
                    outFile = new File(outputDir.fsName + "/" + baseName + "_" + compName + ".psd");
                    opts = new PhotoshopSaveOptions();
                    break;
            }

            tempDoc.saveAs(outFile, opts, true);
            tempDoc.close(SaveOptions.DONOTSAVECHANGES);
            exported++;
        }

        alert("Exported " + exported + " Layer Comps.");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        // Restore the document to its pre-export comp state.
        try { if (savedState) doc.activeHistoryState = savedState; } catch (eHist) {}
        app.displayDialogs = savedDialogMode;
    }
})();
