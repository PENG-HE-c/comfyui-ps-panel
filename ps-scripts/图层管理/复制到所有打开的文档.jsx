/*
 * DuplicateToAllOpenDocs.jsx
 * Duplicates the active layer to all other open documents.
 * Useful for distributing watermarks, logos, or adjustments.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }
    if (app.documents.length < 2) { alert("Need at least 2 open documents."); return; }

    var sourceDoc = app.activeDocument;
    var sourceLayer = sourceDoc.activeLayer;

    var dlg = new Window("dialog", "Duplicate Layer to All Documents");
    dlg.add("statictext", undefined, "Source: " + sourceLayer.name + " (from " + sourceDoc.name + ")");

    var posPanel = dlg.add("panel", undefined, "Position in Target");
    var posDrop = posPanel.add("dropdownlist", undefined, [
        "Top of layer stack",
        "Above active layer",
        "Center of canvas"
    ]);
    posDrop.selection = 0;

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.alignChildren = ["left", "center"];
    var resizeChk = optPanel.add("checkbox", undefined, "Resize to fit target canvas");
    resizeChk.value = false;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Duplicate", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var posIdx = posDrop.selection.index;
    var shouldResize = resizeChk.value;
    var count = 0;

    // The bounds math below uses .as("px") and translate in pixels, so force pixel
    // ruler units (restored afterward) to keep positioning correct regardless of
    // the user's current preference.
    var savedUnits = app.preferences.rulerUnits;
    try {
        app.preferences.rulerUnits = Units.PIXELS;

    for (var i = 0; i < app.documents.length; i++) {
        // duplicate() must run with the source document active; a previous
        // iteration may have left a target document active.
        app.activeDocument = sourceDoc;

        var targetDoc = app.documents[i];
        if (targetDoc === sourceDoc) continue;

        try {
            // duplicate() with a Document as relative object only supports
            // PLACEATBEGINNING; "above active layer" is done with a move() after.
            var dupLayer = sourceLayer.duplicate(targetDoc, ElementPlacement.PLACEATBEGINNING);
            if (posIdx === 1) {
                try { dupLayer.move(targetDoc.activeLayer, ElementPlacement.PLACEBEFORE); } catch (eMv) {}
            }

            if (shouldResize) {
                app.activeDocument = targetDoc;
                var targetW = targetDoc.width.as("px");
                var targetH = targetDoc.height.as("px");
                var layerBounds = dupLayer.bounds;
                var layerW = layerBounds[2].as("px") - layerBounds[0].as("px");
                var layerH = layerBounds[3].as("px") - layerBounds[1].as("px");
                if (layerW !== 0 && layerH !== 0) {
                    var scale = Math.min(targetW / layerW, targetH / layerH) * 100;
                    if (scale < 100) dupLayer.resize(scale, scale, AnchorPosition.MIDDLECENTER);
                }
            }

            // Center of canvas: translate the duplicated layer to the canvas center.
            if (posIdx === 2) {
                app.activeDocument = targetDoc;
                var cb = dupLayer.bounds;
                var cLayerCenterX = (cb[0].as("px") + cb[2].as("px")) / 2;
                var cLayerCenterY = (cb[1].as("px") + cb[3].as("px")) / 2;
                var dx = targetDoc.width.as("px") / 2 - cLayerCenterX;
                var dy = targetDoc.height.as("px") / 2 - cLayerCenterY;
                dupLayer.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
            }

            count++;
        } catch (e) { /* skip */ }
    }

    app.activeDocument = sourceDoc;
    alert("Duplicated '" + sourceLayer.name + "' to " + count + " documents.");

    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
