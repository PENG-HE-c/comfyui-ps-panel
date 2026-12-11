/*
 * SelectSimilarLayers.jsx
 * Finds and selects layers with similar properties to the active layer.
 * Matches by type, blend mode, opacity, or name pattern.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var activeLayer = doc.activeLayer;

    var dlg = new Window("dialog", "Select Similar Layers");

    var refPanel = dlg.add("panel", undefined, "Reference: " + activeLayer.name);
    refPanel.add("statictext", undefined, "Type: " + activeLayer.typename +
                 (activeLayer.typename === "ArtLayer" ? " (" + activeLayer.kind + ")" : " (Group)"));
    refPanel.add("statictext", undefined, "Blend: " + activeLayer.blendMode + " | Opacity: " + Math.round(activeLayer.opacity) + "%");

    var matchPanel = dlg.add("panel", undefined, "Match Criteria");
    matchPanel.orientation = "column";
    matchPanel.alignChildren = ["left", "center"];
    var matchType = matchPanel.add("checkbox", undefined, "Same layer type");
    matchType.value = true;
    var matchBlend = matchPanel.add("checkbox", undefined, "Same blend mode");
    matchBlend.value = false;
    var matchOpacity = matchPanel.add("checkbox", undefined, "Similar opacity (\u00B110%)");
    matchOpacity.value = false;
    var matchVisible = matchPanel.add("checkbox", undefined, "Same visibility state");
    matchVisible.value = false;
    var matchName = matchPanel.add("checkbox", undefined, "Similar name (contains same prefix)");
    matchName.value = false;

    var actionPanel = dlg.add("panel", undefined, "Action");
    var actionDrop = actionPanel.add("dropdownlist", undefined, [
        "List matching layers",
        "Make all matching visible",
        "Hide all matching",
        "Lock all matching",
        "Merge all matching"
    ]);
    actionDrop.selection = 0;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Find", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var criteria = {
        type: matchType.value,
        blend: matchBlend.value,
        opacity: matchOpacity.value,
        visible: matchVisible.value,
        name: matchName.value
    };

    var refKind = activeLayer.typename === "ArtLayer" ? activeLayer.kind : null;
    var refBlend = activeLayer.blendMode;
    var refOpacity = activeLayer.opacity;
    var refVisible = activeLayer.visible;
    var refNamePrefix = namePrefixOf(activeLayer.name);

    var matchingLayers = [];
    findMatching(doc, matchingLayers, criteria, refKind, refBlend, refOpacity, refVisible, refNamePrefix, activeLayer);

    if (matchingLayers.length === 0) {
        alert("No matching layers found.");
        return;
    }

    // Build the report before any action: merging invalidates the cached layer refs.
    var report = "Found " + matchingLayers.length + " matching layers:\n\n";
    for (var r = 0; r < Math.min(matchingLayers.length, 30); r++) {
        report += "  " + matchingLayers[r].name + "\n";
    }
    if (matchingLayers.length > 30) report += "  ... and " + (matchingLayers.length - 30) + " more.";

    var action = actionDrop.selection.index;
    var mergeFailed = false;
    switch (action) {
        case 1:
            for (var v = 0; v < matchingLayers.length; v++) matchingLayers[v].visible = true;
            break;
        case 2:
            for (var h = 0; h < matchingLayers.length; h++) matchingLayers[h].visible = false;
            break;
        case 3:
            for (var l = 0; l < matchingLayers.length; l++) {
                try { matchingLayers[l].allLocked = true; } catch (eLock) {}
            }
            break;
        case 4:
            // Multi-select all matching layers via Action Manager, then merge the
            // selected layers together (DOM merge() merges each layer DOWN into
            // whatever layer happens to be below it).
            try {
                var ids = [];
                for (var m = 0; m < matchingLayers.length; m++) ids.push(matchingLayers[m].id);
                var selDesc = new ActionDescriptor();
                var selRef = new ActionReference();
                selRef.putIdentifier(app.charIDToTypeID("Lyr "), ids[0]);
                selDesc.putReference(app.charIDToTypeID("null"), selRef);
                selDesc.putBoolean(app.charIDToTypeID("MkVs"), false);
                app.executeAction(app.charIDToTypeID("slct"), selDesc, DialogModes.NO);
                for (var a = 1; a < ids.length; a++) {
                    var addDesc = new ActionDescriptor();
                    var addRef = new ActionReference();
                    addRef.putIdentifier(app.charIDToTypeID("Lyr "), ids[a]);
                    addDesc.putReference(app.charIDToTypeID("null"), addRef);
                    addDesc.putEnumerated(
                        app.stringIDToTypeID("selectionModifier"),
                        app.stringIDToTypeID("selectionModifierType"),
                        app.stringIDToTypeID("addToSelection")
                    );
                    addDesc.putBoolean(app.charIDToTypeID("MkVs"), false);
                    app.executeAction(app.charIDToTypeID("slct"), addDesc, DialogModes.NO);
                }
                // Mrg2 with a single layer selected acts as Merge Down; only merge
                // when there is more than one matching layer.
                if (ids.length > 1) {
                    app.executeAction(app.charIDToTypeID("Mrg2"), undefined, DialogModes.NO);
                }
            } catch (eMerge) {
                mergeFailed = true;
            }
            break;
    }

    if (mergeFailed) report += "\n\nMerge failed: the matching layers could not be merged.";
    alert(report);

    function findMatching(container, results, crit, kind, blend, opacity, visible, namePrefix, skip) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            // Compare ids: DOM wrapper objects are not identity-stable, so === can
            // fail to recognize the same layer. Fall back to === if id is unavailable.
            try { if (lyr.id === skip.id) continue; } catch (eId) { if (lyr === skip) continue; }

            var match = true;

            if (crit.type) {
                if (lyr.typename === "ArtLayer" && kind) {
                    if (lyr.kind !== kind) match = false;
                } else if (lyr.typename !== skip.typename) {
                    match = false;
                }
            }

            if (match && crit.blend && lyr.blendMode !== blend) match = false;
            if (match && crit.opacity && Math.abs(lyr.opacity - opacity) > 10) match = false;
            if (match && crit.visible && lyr.visible !== visible) match = false;
            if (match && crit.name) {
                var layerPrefix = namePrefixOf(lyr.name);
                if (layerPrefix.toLowerCase() !== namePrefix.toLowerCase()) match = false;
            }

            if (match) results.push(lyr);

            if (lyr.typename === "LayerSet") {
                findMatching(lyr, results, crit, kind, blend, opacity, visible, namePrefix, skip);
            }
        }
    }

    // Returns the first non-empty token of a layer name, so a leading separator
    // (e.g. "_foo") does not collapse every such layer to an empty "" prefix.
    function namePrefixOf(name) {
        var parts = name.split(/[\s_-]/);
        for (var i = 0; i < parts.length; i++) {
            if (parts[i] !== "") return parts[i];
        }
        return name;
    }
})();
