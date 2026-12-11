/*
 * LayerCompExporter.jsx
 * Exports each layer comp as a separate file.
 * Supports multiple formats and naming conventions.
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

        if (doc.layerComps.length === 0) { alert("No layer comps in this document."); return; }

        var dlg = new Window("dialog", "Export Layer Comps");

        var destPanel = dlg.add("panel", undefined, "Output Folder");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined, (function () { try { return doc.path.fsName; } catch (e) { return Folder.desktop.fsName; } })());
        destField.characters = 40;
        var destBtn = destPanel.add("button", undefined, "Browse...");

        var infoPanel = dlg.add("panel", undefined, "Layer Comps Found: " + doc.layerComps.length);
        var compList = infoPanel.add("listbox", [0, 0, 350, 150], [], { multiselect: true });
        for (var c = 0; c < doc.layerComps.length; c++) {
            var item = compList.add("item", doc.layerComps[c].name);
            item.selected = true;
        }

        var fmtPanel = dlg.add("panel", undefined, "Format");
        fmtPanel.orientation = "row";
        var fmtDrop = fmtPanel.add("dropdownlist", undefined, ["PNG", "JPEG", "TIFF", "PSD", "PDF"]);
        fmtDrop.selection = 0;
        fmtPanel.add("statictext", undefined, "JPEG Quality:");
        var qualField = fmtPanel.add("edittext", undefined, "10");
        qualField.characters = 4;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Export", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Output"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();

        var format = fmtDrop.selection.text;
        var quality = parseInt(qualField.text, 10);
        if (isNaN(quality)) quality = 10;
        if (quality < 0) quality = 0;
        if (quality > 12) quality = 12;

        var selectedComps = [];
        for (var s = 0; s < compList.items.length; s++) {
            if (compList.items[s].selected) selectedComps.push(s);
        }

        // Snapshot the history state so the document's current comp state can
        // be restored in finally, even if an export throws mid-loop.
        var savedState = doc.activeHistoryState;

        var exported = 0;
        var usedNames = {}; // track sanitized names to avoid overwrites
        for (var i = 0; i < selectedComps.length; i++) {
            var comp = doc.layerComps[selectedComps[i]];
            comp.apply();

            var tempDoc = doc.duplicate(comp.name);
            // Flatten only for JPEG: flatten() fills transparency with white
            // (killing PNG/TIFF alpha) and would strip layers from PSD output.
            if (format === "JPEG") tempDoc.flatten();

            var safeName = comp.name.replace(/[\/\\:*?"<>|]/g, "_");
            // Two comps can sanitize to the same name (e.g. "a/b" and "a:b");
            // append an index so the second does not overwrite the first.
            var nameKey = safeName.toLowerCase();
            if (usedNames[nameKey]) {
                usedNames[nameKey]++;
                safeName = safeName + "_" + usedNames[nameKey];
            } else {
                usedNames[nameKey] = 1;
            }
            exportFile(tempDoc, outputDir, safeName, format, quality);
            tempDoc.close(SaveOptions.DONOTSAVECHANGES);
            exported++;
        }

        alert("Exported " + exported + " layer comps.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        // Restore the document to its pre-export comp state.
        try { if (savedState) doc.activeHistoryState = savedState; } catch (eHist) {}
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function exportFile(doc, folder, name, format, quality) {
        var outFile, opts;
        switch (format) {
            case "PNG":
                outFile = new File(folder.fsName + "/" + name + ".png");
                opts = new PNGSaveOptions();
                opts.compression = 6;
                break;
            case "JPEG":
                outFile = new File(folder.fsName + "/" + name + ".jpg");
                opts = new JPEGSaveOptions();
                opts.quality = quality;
                opts.embedColorProfile = true;
                break;
            case "TIFF":
                outFile = new File(folder.fsName + "/" + name + ".tif");
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                break;
            case "PSD":
                outFile = new File(folder.fsName + "/" + name + ".psd");
                opts = new PhotoshopSaveOptions();
                break;
            case "PDF":
                outFile = new File(folder.fsName + "/" + name + ".pdf");
                opts = new PDFSaveOptions();
                opts.preserveEditing = false;
                break;
        }
        doc.saveAs(outFile, opts, true);
    }
})();
