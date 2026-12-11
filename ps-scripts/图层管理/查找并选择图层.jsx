/*
 * FindSelectLayers.jsx
 * Finds and selects layers by name pattern, type, blend mode,
 * or opacity range. Displays results for review.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "Find & Select Layers");

    var searchPanel = dlg.add("panel", undefined, "Search Criteria");
    searchPanel.orientation = "column";
    searchPanel.alignChildren = ["left", "center"];

    var nameGrp = searchPanel.add("group");
    nameGrp.add("statictext", undefined, "Name contains:");
    var nameField = nameGrp.add("edittext", undefined, "");
    nameField.characters = 25;

    var caseSensitive = searchPanel.add("checkbox", undefined, "Case sensitive");
    caseSensitive.value = false;

    var typeGrp = searchPanel.add("group");
    typeGrp.add("statictext", undefined, "Layer type:");
    var typeDrop = typeGrp.add("dropdownlist", undefined, [
        "Any", "Normal", "Text", "Smart Object", "Adjustment",
        "Shape (Solid Fill)", "Group"
    ]);
    typeDrop.selection = 0;

    var blendGrp = searchPanel.add("group");
    blendGrp.add("statictext", undefined, "Blend mode:");
    var blendDrop = blendGrp.add("dropdownlist", undefined, [
        "Any", "Normal", "Multiply", "Screen", "Overlay",
        "Soft Light", "Hard Light", "Darken", "Lighten",
        "Color Dodge", "Color Burn", "Difference"
    ]);
    blendDrop.selection = 0;

    var opacityGrp = searchPanel.add("group");
    opacityGrp.add("statictext", undefined, "Opacity range:");
    var opMinField = opacityGrp.add("edittext", undefined, "0");
    opMinField.characters = 5;
    opacityGrp.add("statictext", undefined, "to");
    var opMaxField = opacityGrp.add("edittext", undefined, "100");
    opMaxField.characters = 5;

    var hiddenChk = searchPanel.add("checkbox", undefined, "Include hidden layers");
    hiddenChk.value = true;

    var actionPanel = dlg.add("panel", undefined, "Action on Found Layers");
    actionPanel.orientation = "column";
    actionPanel.alignChildren = ["left", "center"];
    var actionDrop = actionPanel.add("dropdownlist", undefined, [
        "List Only (report)", "Make Visible", "Hide",
        "Select (make active)", "Lock", "Unlock"
    ]);
    actionDrop.selection = 0;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Find", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    var searchName = nameField.text;
    var isCaseSensitive = caseSensitive.value;
    var typeFilter = typeDrop.selection.index;
    var blendFilter = blendDrop.selection.index;
    var opMin = parseFloat(opMinField.text);
    var opMax = parseFloat(opMaxField.text);
    if (isNaN(opMin)) opMin = 0;
    if (isNaN(opMax)) opMax = 100;
    var includeHidden = hiddenChk.value;
    var actionIndex = actionDrop.selection.index;

    var blendModes = [
        null, BlendMode.NORMAL, BlendMode.MULTIPLY, BlendMode.SCREEN,
        BlendMode.OVERLAY, BlendMode.SOFTLIGHT, BlendMode.HARDLIGHT,
        BlendMode.DARKEN, BlendMode.LIGHTEN, BlendMode.COLORDODGE,
        BlendMode.COLORBURN, BlendMode.DIFFERENCE
    ];

    var found = [];
    searchLayers(doc, found, searchName, isCaseSensitive, typeFilter,
                  blendFilter, blendModes, opMin, opMax, includeHidden);

    if (found.length === 0) {
        alert("No layers found matching criteria.");
        return;
    }

    // Apply action
    var skipped = 0;
    for (var i = 0; i < found.length; i++) {
        try {
            switch (actionIndex) {
                case 1: found[i].visible = true; break;
                case 2: found[i].visible = false; break;
                case 3:
                    if (i === 0) doc.activeLayer = found[i];
                    break;
                case 4: found[i].allLocked = true; break;
                case 5: found[i].allLocked = false; break;
            }
        } catch (eAct) {
            // Background layers reject lock changes (and some layers reject
            // visibility/selection) — skip instead of aborting the loop.
            skipped++;
        }
    }

    // Show report
    var report = "Found " + found.length + " layers:\n\n";
    for (var j = 0; j < Math.min(found.length, 50); j++) {
        report += (j + 1) + ". " + found[j].name + " (" + found[j].typename +
                  ", " + Math.round(found[j].opacity) + "%)\n";
    }
    if (found.length > 50) report += "\n... and " + (found.length - 50) + " more.";
    if (skipped > 0) report += "\n" + skipped + " layer(s) skipped (action could not be applied).";
    alert(report);

    function searchLayers(container, results, name, caseSens, typeIdx,
                           blendIdx, blendArr, minOp, maxOp, inclHidden) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];

            if (!inclHidden && !lyr.visible) continue;

            var matches = true;

            // Name filter
            if (name) {
                var layerName = caseSens ? lyr.name : lyr.name.toLowerCase();
                var searchStr = caseSens ? name : name.toLowerCase();
                if (layerName.indexOf(searchStr) === -1) matches = false;
            }

            // Type filter
            if (matches && typeIdx > 0) {
                if (typeIdx === 6) {
                    if (lyr.typename !== "LayerSet") matches = false;
                } else if (lyr.typename === "LayerSet") {
                    matches = false;
                } else {
                    var kindMatch = false;
                    switch (typeIdx) {
                        case 1: kindMatch = (lyr.kind === LayerKind.NORMAL); break;
                        case 2: kindMatch = (lyr.kind === LayerKind.TEXT); break;
                        case 3: kindMatch = (lyr.kind === LayerKind.SMARTOBJECT); break;
                        case 4: kindMatch = isAdjustmentLayer(lyr); break;
                        case 5: kindMatch = (lyr.kind === LayerKind.SOLIDFILL); break;
                    }
                    if (!kindMatch) matches = false;
                }
            }

            // Blend mode filter
            if (matches && blendIdx > 0 && blendArr[blendIdx]) {
                if (lyr.blendMode !== blendArr[blendIdx]) matches = false;
            }

            // Opacity filter
            if (matches && (lyr.opacity < minOp || lyr.opacity > maxOp)) {
                matches = false;
            }

            if (matches) results.push(lyr);

            // Recurse into groups
            if (lyr.typename === "LayerSet") {
                searchLayers(lyr, results, name, caseSens, typeIdx,
                             blendIdx, blendArr, minOp, maxOp, inclHidden);
            }
        }
    }

    function isAdjustmentLayer(layer) {
        var adjustmentKinds = [
            LayerKind.LEVELS, LayerKind.CURVES, LayerKind.COLORBALANCE,
            LayerKind.BRIGHTNESSCONTRAST, LayerKind.HUESATURATION,
            LayerKind.SELECTIVECOLOR, LayerKind.CHANNELMIXER,
            LayerKind.GRADIENTMAP, LayerKind.INVERSION,
            LayerKind.THRESHOLD, LayerKind.POSTERIZE,
            LayerKind.PHOTOFILTER, LayerKind.EXPOSURE,
            LayerKind.VIBRANCE, LayerKind.COLORLOOKUP,
            LayerKind.BLACKANDWHITE
        ];
        for (var k = 0; k < adjustmentKinds.length; k++) {
            if (layer.kind === adjustmentKinds[k]) return true;
        }
        return false;
    }
})();
