/*
 * QuickExportCurrentLayer.jsx
 * One-click export of the active layer as a standalone PNG file.
 * Trims transparent pixels and saves to the document's folder.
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

        var activeLayer = doc.activeLayer;
        var layerName = activeLayer.name.replace(/[\/\\:*?"<>|]/g, "_");
        // Default to "layer" if the name is blank/whitespace after sanitizing.
        if (!layerName.replace(/^\s+|\s+$/g, "")) layerName = "layer";

        // Record the active layer's position (index path) so we reveal the SAME layer in
        // the duplicate — matching by name selects the wrong one when names repeat.
        // Match by layer id: DOM wrappers are distinct objects, so === on wrappers
        // may never be true even for the same underlying layer.
        var targetId = null;
        try { targetId = activeLayer.id; } catch (eId) {}
        var layerPath = [];
        getLayerPath(doc, activeLayer, targetId, layerPath);

        // Determine save location (doc.path throws on an unsaved document)
        var saveFolder = Folder.desktop;
        try { saveFolder = doc.path; } catch (eP) {}
        if (!saveFolder.exists) saveFolder.create();

        // Avoid silently overwriting an existing file: append _1/_2/... if needed.
        var saveFile = new File(saveFolder.fsName + "/" + layerName + ".png");
        var dupIndex = 1;
        while (saveFile.exists) {
            saveFile = new File(saveFolder.fsName + "/" + layerName + "_" + dupIndex + ".png");
            dupIndex++;
        }

        // Duplicate just this layer to a new document
        var tempDoc = doc.duplicate(layerName);

        // Reveal the SAME layer (by recorded path) plus its parent groups.
        // showByPath hides every sibling at each level of the descent, so no
        // separate top-level hide pass is needed.
        if (layerPath.length > 0) {
            showByPath(tempDoc, layerPath);
        } else {
            // Fallback: hide the top level, then reveal the first name match.
            for (var i = 0; i < tempDoc.layers.length; i++) {
                tempDoc.layers[i].visible = false;
            }
            setLayerVisible(tempDoc, activeLayer.name);
        }

        tempDoc.flatten();

        // Trim transparent pixels
        try { tempDoc.trim(TrimType.TRANSPARENT); } catch (e) { /* no transparency */ }

        // Save as PNG
        var pngOpts = new PNGSaveOptions();
        pngOpts.compression = 6;
        pngOpts.interlaced = false;
        tempDoc.saveAs(saveFile, pngOpts, true);
        tempDoc.close(SaveOptions.DONOTSAVECHANGES);

        alert("Exported: " + saveFile.fsName + "\n" +
              "Size: " + Math.round(saveFile.length / 1024) + " KB");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    function getLayerPath(container, target, targetId, path) {
        for (var i = 0; i < container.layers.length; i++) {
            var isMatch = false;
            if (targetId !== null) {
                // .id can throw on some layer types — fall back to wrapper comparison.
                try { isMatch = (container.layers[i].id === targetId); }
                catch (eId2) { isMatch = (container.layers[i] == target); }
            } else {
                isMatch = (container.layers[i] == target);
            }
            if (isMatch) { path.push(i); return true; }
            if (container.layers[i].typename === "LayerSet") {
                path.push(i);
                if (getLayerPath(container.layers[i], target, targetId, path)) return true;
                path.pop();
            }
        }
        return false;
    }

    function showByPath(container, path) {
        var layer = null;
        for (var i = 0; i < path.length; i++) {
            // Hide ALL children at this level first, so siblings inside ancestor
            // groups don't stay visible and pollute the export.
            for (var j = 0; j < container.layers.length; j++) {
                container.layers[j].visible = false;
            }
            layer = container.layers[path[i]];
            layer.visible = true; // reveal target and each parent group along the path
            container = layer;
        }
        return layer;
    }

    function setLayerVisible(container, name) {
        for (var i = 0; i < container.layers.length; i++) {
            if (container.layers[i].name === name) {
                container.layers[i].visible = true;
                return true;
            }
            if (container.layers[i].typename === "LayerSet") {
                if (setLayerVisible(container.layers[i], name)) {
                    container.layers[i].visible = true;
                    return true;
                }
            }
        }
        return false;
    }
})();
