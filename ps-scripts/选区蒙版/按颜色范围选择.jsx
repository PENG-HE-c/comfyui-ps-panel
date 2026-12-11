/*
 * SelectByColorRange.jsx
 * Creates a selection based on a specific color with adjustable tolerance.
 * More control than the standard Color Range dialog.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var _savedRU = app.preferences.rulerUnits;

    var dlg = new Window("dialog", "Select by Color Range");

    var colorPanel = dlg.add("panel", undefined, "Target Color (RGB)");
    colorPanel.orientation = "row";
    colorPanel.add("statictext", undefined, "R:");
    var rField = colorPanel.add("edittext", undefined, "255");
    rField.characters = 4;
    colorPanel.add("statictext", undefined, "G:");
    var gField = colorPanel.add("edittext", undefined, "255");
    gField.characters = 4;
    colorPanel.add("statictext", undefined, "B:");
    var bField = colorPanel.add("edittext", undefined, "255");
    bField.characters = 4;

    var useCurrentBtn = dlg.add("button", undefined, "Use Current Foreground Color");

    var tolPanel = dlg.add("panel", undefined, "Settings");
    tolPanel.orientation = "column";
    tolPanel.alignChildren = ["left", "center"];
    var tolGrp = tolPanel.add("group");
    tolGrp.add("statictext", undefined, "Fuzziness (0-200):");
    var tolField = tolGrp.add("edittext", undefined, "40");
    tolField.characters = 6;

    var featherGrp = tolPanel.add("group");
    featherGrp.add("statictext", undefined, "Feather (px):");
    var featherField = featherGrp.add("edittext", undefined, "0");
    featherField.characters = 6;

    var actionPanel = dlg.add("panel", undefined, "After Selection");
    actionPanel.orientation = "column";
    actionPanel.alignChildren = ["left", "center"];
    var actionDrop = actionPanel.add("dropdownlist", undefined, [
        "Just create selection",
        "Create layer mask",
        "Delete selected area",
        "Fill with foreground color",
        "Invert selection"
    ]);
    actionDrop.selection = 0;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Select", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    useCurrentBtn.onClick = function () {
        var fg = app.foregroundColor;
        rField.text = Math.round(fg.rgb.red);
        gField.text = Math.round(fg.rgb.green);
        bField.text = Math.round(fg.rgb.blue);
    };

    if (dlg.show() !== 1) return;

    app.preferences.rulerUnits = Units.PIXELS;
    try {
    var targetR = parseInt(rField.text, 10);
    var targetG = parseInt(gField.text, 10);
    var targetB = parseInt(bField.text, 10);
    var fuzziness = parseInt(tolField.text, 10);
    var feather = parseInt(featherField.text, 10);
    var action = actionDrop.selection.index;

    if (isNaN(targetR) || isNaN(targetG) || isNaN(targetB) ||
        targetR < 0 || targetR > 255 || targetG < 0 || targetG > 255 || targetB < 0 || targetB > 255) {
        alert("Please enter valid R/G/B values between 0 and 255.");
        return;
    }
    if (isNaN(fuzziness) || fuzziness < 0 || fuzziness > 200) {
        alert("Please enter a valid fuzziness between 0 and 200.");
        return;
    }
    if (isNaN(feather)) feather = 0;

    // Direct Color Range event, matching the ScriptListener-recorded form.
    var colorRangeDesc = new ActionDescriptor();
    colorRangeDesc.putInteger(app.charIDToTypeID("Fzns"), fuzziness);

    var colorDesc = new ActionDescriptor();
    colorDesc.putDouble(app.charIDToTypeID("Rd  "), targetR);
    colorDesc.putDouble(app.charIDToTypeID("Grn "), targetG);
    colorDesc.putDouble(app.charIDToTypeID("Bl  "), targetB);
    colorRangeDesc.putObject(app.charIDToTypeID("Mnm "), app.charIDToTypeID("RGBC"), colorDesc);

    var maxColorDesc = new ActionDescriptor();
    maxColorDesc.putDouble(app.charIDToTypeID("Rd  "), targetR);
    maxColorDesc.putDouble(app.charIDToTypeID("Grn "), targetG);
    maxColorDesc.putDouble(app.charIDToTypeID("Bl  "), targetB);
    colorRangeDesc.putObject(app.charIDToTypeID("Mxm "), app.charIDToTypeID("RGBC"), maxColorDesc);

    app.executeAction(app.charIDToTypeID("ClrR"), colorRangeDesc, DialogModes.NO);

    // Apply feather
    if (feather > 0) {
        try { doc.selection.feather(feather); } catch (e) {}
    }

    // Color Range can match nothing; verify before acting on the selection.
    var hasSel = true;
    try { var _b = doc.selection.bounds; } catch (eSel) { hasSel = false; }
    if (!hasSel) { alert("Color Range matched no pixels."); return; }

    // Post-selection action
    var actionFailed = false;
    switch (action) {
        case 1: // Layer mask
            if (doc.activeLayer.isBackgroundLayer) { alert("Cannot add a layer mask to the Background layer. Convert it to a normal layer first."); return; }
            addLayerMask();
            break;
        case 2: // Delete
            // clear() on a Background layer fills with the background color, not transparency.
            if (doc.activeLayer.isBackgroundLayer) { alert("Deleting on the Background layer fills with the background color \u2014 convert it to a normal layer first."); return; }
            try {
                doc.selection.clear();
                doc.selection.deselect();
            } catch (eDel) { actionFailed = true; }
            break;
        case 3: // Fill
            try {
                doc.selection.fill(app.foregroundColor);
                doc.selection.deselect();
            } catch (eFill) { actionFailed = true; }
            break;
        case 4: // Invert
            try {
                doc.selection.invert();
            } catch (eInv) { actionFailed = true; }
            break;
    }

    if (actionFailed) {
        alert("Color Range selection was created, but the post-selection action failed.");
    } else {
        var actionMessages = [
            "Color Range selection created.",
            "Color Range selection created and applied as a layer mask.",
            "Color Range selection created and the selected area deleted.",
            "Color Range selection created and filled with the foreground color.",
            "Color Range selection created and inverted."
        ];
        alert(actionMessages[action]);
    }
    } finally {
        app.preferences.rulerUnits = _savedRU;
    }

    function addLayerMask() {
        var desc = new ActionDescriptor();
        desc.putClass(app.charIDToTypeID("Nw  "), app.charIDToTypeID("Chnl"));
        var ref = new ActionReference();
        ref.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("Msk "));
        desc.putReference(app.charIDToTypeID("At  "), ref);
        desc.putEnumerated(app.charIDToTypeID("Usng"), app.charIDToTypeID("UsrM"), app.charIDToTypeID("RvlS"));
        app.executeAction(app.charIDToTypeID("Mk  "), desc, DialogModes.NO);
    }
})();
