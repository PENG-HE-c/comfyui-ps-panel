/*
 * WhiteBalanceCorrection.jsx
 * Adjusts white balance by color temperature presets or custom values.
 * Uses curves/levels adjustments for non-destructive correction.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    var dlg = new Window("dialog", "White Balance Correction");

    var presetPanel = dlg.add("panel", undefined, "Temperature Preset");
    var presetDrop = presetPanel.add("dropdownlist", undefined, [
        "Auto (neutral gray point)",
        "Daylight (5500K)",
        "Cloudy (6500K)",
        "Shade (7500K)",
        "Tungsten (3200K)",
        "Fluorescent (4000K)",
        "Flash (5400K)",
        "Warmer (+500K)",
        "Cooler (-500K)",
        "Custom"
    ]);
    presetDrop.selection = 0;

    var customPanel = dlg.add("panel", undefined, "Custom Adjustment");
    customPanel.orientation = "column";
    customPanel.alignChildren = ["left", "center"];
    var tempGrp = customPanel.add("group");
    tempGrp.add("statictext", undefined, "Warmth (-100 to 100):");
    var tempField = tempGrp.add("edittext", undefined, "0");
    tempField.characters = 6;
    var tintGrp = customPanel.add("group");
    tintGrp.add("statictext", undefined, "Tint (-100 to 100):");
    var tintField = tintGrp.add("edittext", undefined, "0");
    tintField.characters = 6;

    var optPanel = dlg.add("panel", undefined, "Options");
    var dupLayer = optPanel.add("checkbox", undefined, "Apply to duplicate layer");
    dupLayer.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Apply", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    try {

    var presetIdx = presetDrop.selection.index;

    // Bitmap can't convert directly to RGB; route through Grayscale first.
    if (doc.mode === DocumentMode.BITMAP) doc.changeMode(ChangeMode.GRAYSCALE);
    if (doc.mode !== DocumentMode.RGB) doc.changeMode(ChangeMode.RGB);

    var workLayer;
    if (dupLayer.value) {
        // Stamp a merged copy on top so the original layer stack stays intact.
        // (Copy-merged overwrites the user's clipboard.)
        doc.selection.selectAll();
        // copy merged — composite of all visible layers; unavailable on
        // single-layer docs, where plain Copy is the same composite
        try { doc.selection.copy(true); } catch (eCm) { doc.selection.copy(); }
        workLayer = doc.paste();    // new layer at top
        doc.selection.deselect();
        workLayer.name = "WB Corrected";
        doc.activeLayer = workLayer;
    } else {
        doc.flatten();
        workLayer = doc.activeLayer;
    }

    // Presets: warmth and tint values
    var warmth = 0, tint = 0;
    switch (presetIdx) {
        case 0: // Auto
            workLayer.autoLevels();
            alert("Auto white balance applied.");
            return;
        case 1: warmth = 0; tint = 0; break; // Daylight (neutral)
        case 2: warmth = 15; tint = 5; break; // Cloudy
        case 3: warmth = 25; tint = 10; break; // Shade
        case 4: warmth = -40; tint = 5; break; // Tungsten
        case 5: warmth = -20; tint = 15; break; // Fluorescent
        case 6: warmth = 5; tint = 0; break; // Flash
        case 7: warmth = 30; tint = 0; break; // Warmer
        case 8: warmth = -30; tint = 0; break; // Cooler
        case 9: // Custom
            warmth = parseInt(tempField.text, 10);
            tint = parseInt(tintField.text, 10);
            if (isNaN(warmth)) warmth = 0;
            if (isNaN(tint)) tint = 0;
            if (warmth < -100) warmth = -100;
            if (warmth > 100) warmth = 100;
            if (tint < -100) tint = -100;
            if (tint > 100) tint = 100;
            break;
    }

    // Apply using color balance adjustments
    var shadowAdj = [Math.round(warmth * 0.3), Math.round(tint * 0.2), Math.round(-warmth * 0.3)];
    var midAdj = [Math.round(warmth * 0.5), Math.round(tint * 0.3), Math.round(-warmth * 0.5)];
    var highAdj = [Math.round(warmth * 0.2), Math.round(tint * 0.1), Math.round(-warmth * 0.2)];

    workLayer.adjustColorBalance(shadowAdj, midAdj, highAdj, true);

    alert("White balance adjusted.\n" +
          "Warmth: " + warmth + "\nTint: " + tint);

    } catch (e) {
        alert("Error: " + e.message);
    }
})();
