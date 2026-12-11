/*
 * SelectionFromTransparency.jsx
 * Creates a selection from the active layer's transparency.
 * Options for expanding, contracting, feathering, and saving as channel.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var _savedRU = app.preferences.rulerUnits;

    var dlg = new Window("dialog", "Selection from Transparency");

    var optPanel = dlg.add("panel", undefined, "Options");
    optPanel.orientation = "column";
    optPanel.alignChildren = ["left", "center"];

    var expandGrp = optPanel.add("group");
    expandGrp.add("statictext", undefined, "Expand/Contract (px):");
    var expandField = expandGrp.add("edittext", undefined, "0");
    expandField.characters = 6;
    optPanel.add("statictext", undefined, "   (positive = expand, negative = contract)");

    var featherGrp = optPanel.add("group");
    featherGrp.add("statictext", undefined, "Feather (px):");
    var featherField = featherGrp.add("edittext", undefined, "0");
    featherField.characters = 6;

    var invertChk = optPanel.add("checkbox", undefined, "Invert selection");
    invertChk.value = false;

    var actionPanel = dlg.add("panel", undefined, "Action");
    actionPanel.orientation = "column";
    actionPanel.alignChildren = ["left", "center"];
    var actionDrop = actionPanel.add("dropdownlist", undefined, [
        "Create selection only",
        "Save as alpha channel",
        "Create layer mask on target layer",
        "Stroke selection outline"
    ]);
    actionDrop.selection = 0;

    var strokePanel = dlg.add("panel", undefined, "Stroke Settings (if applicable)");
    strokePanel.orientation = "row";
    strokePanel.add("statictext", undefined, "Width:");
    var strokeWidth = strokePanel.add("edittext", undefined, "2");
    strokeWidth.characters = 4;
    strokePanel.add("statictext", undefined, "px");

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Create", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    app.preferences.rulerUnits = Units.PIXELS;
    try {
    var expand = parseInt(expandField.text, 10);
    var feather = parseInt(featherField.text, 10);
    var shouldInvert = invertChk.value;
    var action = actionDrop.selection.index;
    var strokeW = parseInt(strokeWidth.text, 10);

    if (isNaN(expand)) expand = 0;
    if (isNaN(feather)) feather = 0;
    if (action === 3 && (isNaN(strokeW) || strokeW <= 0)) {
        alert("Please enter a valid stroke width greater than 0.");
        return;
    }

    // Select layer transparency via Action Manager
    var desc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
    desc.putReference(app.charIDToTypeID("null"), ref);
    var ref2 = new ActionReference();
    ref2.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("Trsp"));
    desc.putReference(app.charIDToTypeID("T   "), ref2);
    try {
        app.executeAction(app.charIDToTypeID("setd"), desc, DialogModes.NO);
    } catch (eTrsp) {
        alert("Could not load transparency for this layer (Background, adjustment, and group layers have no transparency channel).");
        return;
    }

    // Modify selection
    if (expand > 0) doc.selection.expand(UnitValue(expand, "px"));
    if (expand < 0) doc.selection.contract(UnitValue(Math.abs(expand), "px"));
    if (feather > 0) doc.selection.feather(feather);
    if (shouldInvert) doc.selection.invert();

    // Contracting/feathering can empty the selection entirely; verify before acting on it.
    var stillHasSel = true;
    try { var _modBounds = doc.selection.bounds; } catch (eEmpty) { stillHasSel = false; }
    if (!stillHasSel) {
        alert("The selection became empty after modification.");
        return;
    }

    // Action
    switch (action) {
        case 1: // Save as alpha channel
            var chan = doc.channels.add();
            chan.name = uniqueChannelName(doc.activeLayer.name + " Alpha");
            chan.kind = ChannelType.SELECTEDAREA;
            doc.selection.store(chan);
            break;
        case 2: // Layer mask
            if (doc.activeLayer.isBackgroundLayer) { alert("Cannot add a layer mask to the Background layer. Convert it to a normal layer first."); return; }
            var maskDesc = new ActionDescriptor();
            maskDesc.putClass(app.charIDToTypeID("Nw  "), app.charIDToTypeID("Chnl"));
            var maskRef = new ActionReference();
            maskRef.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("Msk "));
            maskDesc.putReference(app.charIDToTypeID("At  "), maskRef);
            maskDesc.putEnumerated(app.charIDToTypeID("Usng"), app.charIDToTypeID("UsrM"), app.charIDToTypeID("RvlS"));
            app.executeAction(app.charIDToTypeID("Mk  "), maskDesc, DialogModes.NO);
            break;
        case 3: // Stroke
            var strokeColor = app.foregroundColor;
            doc.selection.stroke(strokeColor, strokeW, StrokeLocation.CENTER, ColorBlendMode.NORMAL, 100);
            doc.selection.deselect();
            break;
    }

    alert("Selection created from layer transparency.");
    } finally {
        app.preferences.rulerUnits = _savedRU;
    }

    function uniqueChannelName(baseName) {
        var exists = function (nm) {
            for (var i = 0; i < doc.channels.length; i++) {
                if (doc.channels[i].name === nm) return true;
            }
            return false;
        };
        if (!exists(baseName)) return baseName;
        var n = 2;
        while (exists(baseName + " " + n)) n++;
        return baseName + " " + n;
    }
})();
