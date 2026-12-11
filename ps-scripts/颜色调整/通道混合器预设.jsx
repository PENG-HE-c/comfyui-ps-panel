/*
 * ChannelMixerPresets.jsx
 * Applies channel mixer presets for creative color effects.
 * Includes B&W conversions, cross-processing, and split toning.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        if (doc.mode !== DocumentMode.RGB) { alert("Document must be in RGB mode."); return; }

        var dlg = new Window("dialog", "Channel Mixer Presets");

        var presetPanel = dlg.add("panel", undefined, "Select Preset");
        var presetDrop = presetPanel.add("dropdownlist", undefined, [
            "B&W - High Contrast",
            "B&W - Infrared Effect",
            "B&W - Film Noir",
            "B&W - Landscape (Green emphasis)",
            "B&W - Portrait (Warm)",
            "Vintage Warm Tone",
            "Cool Blue Shift",
            "Cross Process (Green/Yellow)",
            "Desaturated Cyan",
            "Golden Hour Simulation",
            "Sepia Tone",
            "Cinematic Teal & Orange"
        ]);
        presetDrop.selection = 0;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.alignChildren = ["left", "center"];
        var newLayer = optPanel.add("checkbox", undefined, "Apply as new adjustment (duplicate layer)");
        newLayer.value = true;
        var opGrp = optPanel.add("group");
        opGrp.add("statictext", undefined, "Effect opacity (%):");
        var opField = opGrp.add("edittext", undefined, "100");
        opField.characters = 5;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var presetIdx = presetDrop.selection.index;
        var useNewLayer = newLayer.value;
        var opacity = parseInt(opField.text, 10);
        if (isNaN(opacity) || opacity < 0) opacity = 100;
        if (opacity > 100) opacity = 100;

        var targetLayer;
        if (useNewLayer) {
            // Stamp a merged copy on top so the original layer stack stays
            // intact. (Copy-merged overwrites the user's clipboard.)
            doc.selection.selectAll();
            // copy merged — composite of all visible layers; unavailable on
            // single-layer docs, where plain Copy is the same composite
            try { doc.selection.copy(true); } catch (eCm) { doc.selection.copy(); }
            targetLayer = doc.paste();  // new layer at top
            doc.selection.deselect();
            targetLayer.name = presetDrop.selection.text;
            targetLayer.opacity = opacity;
            doc.activeLayer = targetLayer;
        } else {
            doc.flatten();
            targetLayer = doc.activeLayer;
        }

        switch (presetIdx) {
            case 0: // B&W High Contrast
                targetLayer.mixChannels([[40, 34, 60, 0]], true);
                targetLayer.adjustBrightnessContrast(5, 30);
                break;
            case 1: // B&W Infrared
                targetLayer.mixChannels([[-40, 200, -30, 0]], true);
                break;
            case 2: // B&W Film Noir
                targetLayer.mixChannels([[80, 20, 20, 0]], true);
                targetLayer.adjustBrightnessContrast(-10, 50);
                break;
            case 3: // B&W Landscape
                targetLayer.mixChannels([[-10, 80, 30, 0]], true);
                break;
            case 4: // B&W Portrait
                targetLayer.mixChannels([[60, 30, 10, 0]], true);
                break;
            case 5: // Vintage Warm
                targetLayer.mixChannels([[110, -5, -5, 0], [-5, 105, 0, 0], [-10, -10, 100, 0]]);
                break;
            case 6: // Cool Blue
                targetLayer.mixChannels([[90, 0, 10, 0], [0, 90, 10, 0], [0, 10, 110, 0]]);
                break;
            case 7: // Cross Process
                targetLayer.mixChannels([[80, 30, -10, 0], [0, 110, 10, 0], [-10, 0, 90, 0]]);
                break;
            case 8: // Desaturated Cyan
                targetLayer.mixChannels([[80, 10, 10, 0], [10, 90, 0, 0], [5, 15, 100, 0]]);
                break;
            case 9: // Golden Hour
                targetLayer.mixChannels([[120, 0, -20, 0], [0, 100, 0, 0], [-20, 0, 80, 0]]);
                break;
            case 10: // Sepia
                targetLayer.mixChannels([[60, 32, 8, 0]], true);
                targetLayer.mixChannels([[110, -5, -5, 0], [0, 100, 0, 0], [-10, 0, 80, 0]]);
                break;
            case 11: // Teal & Orange
                targetLayer.mixChannels([[110, 0, -10, 0], [-10, 100, 10, 0], [-10, 20, 100, 0]]);
                break;
        }

        alert("Applied: " + presetDrop.selection.text);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
