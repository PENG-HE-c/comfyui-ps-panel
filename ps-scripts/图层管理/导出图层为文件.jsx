/*
 * ExportLayersToFiles.jsx
 * Exports each layer (or group) as an individual file.
 * Faster alternative to the built-in script with more options.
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

        var dlg = new Window("dialog", "Export Layers to Files");

        var destPanel = dlg.add("panel", undefined, "Destination");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined,
            (function () { try { return doc.path.fsName; } catch (eP) { return Folder.desktop.fsName; } })());
        destField.characters = 40;
        var destBtn = destPanel.add("button", undefined, "Browse...");

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var fmtGrp = optPanel.add("group");
        fmtGrp.add("statictext", undefined, "Format:");
        var fmtDrop = fmtGrp.add("dropdownlist", undefined, ["PNG", "JPEG", "TIFF", "PSD"]);
        fmtDrop.selection = 0;

        var prefixGrp = optPanel.add("group");
        prefixGrp.add("statictext", undefined, "Prefix:");
        var prefixField = prefixGrp.add("edittext", undefined, doc.name.replace(/\.[^.]+$/, "") + "_");
        prefixField.characters = 25;

        var namingGrp = optPanel.add("group");
        namingGrp.add("statictext", undefined, "Naming:");
        var namingDrop = namingGrp.add("dropdownlist", undefined, [
            "Layer Name", "Sequential Number", "Both (Number_Name)"
        ]);
        namingDrop.selection = 0;

        var exportHidden = optPanel.add("checkbox", undefined, "Export hidden layers");
        exportHidden.value = false;
        var groupsAsMerged = optPanel.add("checkbox", undefined, "Merge groups before export");
        groupsAsMerged.value = true;
        var trimLayers = optPanel.add("checkbox", undefined, "Trim transparent pixels");
        trimLayers.value = false;

        var qualGrp = optPanel.add("group");
        qualGrp.add("statictext", undefined, "JPEG Quality:");
        var qualField = qualGrp.add("edittext", undefined, "10");
        qualField.characters = 4;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Export", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Destination"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();

        var format = fmtDrop.selection.text;
        var prefix = prefixField.text;
        var naming = namingDrop.selection.index;
        var includeHidden = exportHidden.value;
        var mergeGroups = groupsAsMerged.value;
        var shouldTrim = trimLayers.value;
        var jpgQuality = parseInt(qualField.text, 10);
        if (isNaN(jpgQuality)) jpgQuality = 10;
        if (jpgQuality < 0) jpgQuality = 0;
        if (jpgQuality > 12) jpgQuality = 12;

        var exportCount = 0;
        var layerIndex = 0;

        // Store original visibility
        var visibilityMap = [];
        storeVisibility(doc, visibilityMap);

        // Hide all layers first
        hideAllLayers(doc);

        // Process each top-level layer/group
        for (var i = 0; i < doc.layers.length; i++) {
            var layer = doc.layers[i];
            if (!includeHidden && !visibilityMap[layer.id]) continue;

            layer.visible = true;

            var layerName = sanitizeFilename(layer.name);
            var fileName;
            switch (naming) {
                case 0: fileName = prefix + layerName; break;
                case 1: fileName = prefix + padNum(layerIndex + 1, 4); break;
                case 2: fileName = prefix + padNum(layerIndex + 1, 4) + "_" + layerName; break;
            }

            var tempDoc = doc.duplicate(fileName);
            if (mergeGroups) {
                // mergeVisibleLayers preserves transparency; flatten() would fill
                // it with white, breaking alpha for PNG/TIFF and making trim a no-op.
                try { tempDoc.mergeVisibleLayers(); } catch (eM) {}
            } else {
                // Keep only the exported layer/group; remove the other (hidden) top-level
                // layers so the file isn't the whole document (matters for PSD/TIFF).
                removeHiddenTopLayers(tempDoc);
            }
            if (shouldTrim) {
                try { tempDoc.trim(TrimType.TRANSPARENT); } catch (trimErr) { /* ignore */ }
            }

            saveLayerFile(tempDoc, outputDir, fileName, format, jpgQuality);
            tempDoc.close(SaveOptions.DONOTSAVECHANGES);

            layer.visible = false;
            exportCount++;
            layerIndex++;
        }

        alert("Exported " + exportCount + " layers.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        // Restore visibility even if an error occurred mid-export (was previously only
        // restored on the success path, leaving the document with all layers hidden).
        if (visibilityMap) { try { restoreVisibility(doc, visibilityMap); } catch (eRV) {} }
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function storeVisibility(container, map) {
        for (var i = 0; i < container.layers.length; i++) {
            map[container.layers[i].id] = container.layers[i].visible; // key by id (names can collide)
            if (container.layers[i].typename === "LayerSet") {
                storeVisibility(container.layers[i], map);
            }
        }
    }

    function restoreVisibility(container, map) {
        for (var i = 0; i < container.layers.length; i++) {
            if (map[container.layers[i].id] !== undefined) {
                container.layers[i].visible = map[container.layers[i].id];
            }
            if (container.layers[i].typename === "LayerSet") {
                restoreVisibility(container.layers[i], map);
            }
        }
    }

    function removeHiddenTopLayers(d) {
        for (var i = d.layers.length - 1; i >= 0; i--) {
            if (!d.layers[i].visible) {
                try { d.layers[i].remove(); } catch (eRem) {}
            }
        }
    }

    function hideAllLayers(container) {
        for (var i = 0; i < container.layers.length; i++) {
            container.layers[i].visible = false;
        }
    }

    function sanitizeFilename(name) {
        return name.replace(/[\/\\:*?"<>|]/g, "_");
    }

    function padNum(n, len) {
        var s = n.toString();
        while (s.length < len) s = "0" + s;
        return s;
    }

    function saveLayerFile(doc, folder, name, format, quality) {
        var ext, opts;
        switch (format) {
            case "PNG":
                ext = "png";
                opts = new PNGSaveOptions();
                opts.compression = 6;
                break;
            case "JPEG":
                ext = "jpg";
                opts = new JPEGSaveOptions();
                opts.quality = quality;
                if (doc.layers.length > 1) doc.flatten();
                break;
            case "TIFF":
                ext = "tif";
                opts = new TiffSaveOptions();
                opts.imageCompression = TIFFEncoding.TIFFLZW;
                break;
            case "PSD":
                ext = "psd";
                opts = new PhotoshopSaveOptions();
                break;
        }
        // Uniquify so duplicate layer names don't silently overwrite earlier exports.
        var outFile = new File(folder.fsName + "/" + name + "." + ext);
        var n = 1;
        while (outFile.exists) {
            outFile = new File(folder.fsName + "/" + name + "_" + n + "." + ext);
            n++;
        }
        doc.saveAs(outFile, opts, true);
    }
})();
