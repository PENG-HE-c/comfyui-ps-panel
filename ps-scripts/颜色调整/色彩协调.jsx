/*
 * HarmonizeColors.jsx
 * Applies color grading/harmonization effects to unify the color palette.
 * Offers complementary, analogous, and triadic color harmonies.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Harmonize Colors");

        var harmPanel = dlg.add("panel", undefined, "Color Harmony");
        harmPanel.orientation = "column";
        harmPanel.alignChildren = ["left", "center"];
        var harmDrop = harmPanel.add("dropdownlist", undefined, [
            "Warm Harmonize (golden tones)",
            "Cool Harmonize (blue tones)",
            "Desaturate + Warm Tint",
            "Desaturate + Cool Tint",
            "Vintage Film (faded blacks)",
            "High Key (bright and airy)",
            "Low Key (dark and moody)",
            "Matte Film Look",
            "Cross-Process Effect"
        ]);
        harmDrop.selection = 0;

        var strengthGrp = dlg.add("group");
        strengthGrp.add("statictext", undefined, "Strength (%):");
        var strengthField = strengthGrp.add("edittext", undefined, "50");
        strengthField.characters = 5;

        var nonDestructive = dlg.add("checkbox", undefined, "Non-destructive (separate layer)");
        nonDestructive.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var harmIdx = harmDrop.selection.index;
        var strength = parseInt(strengthField.text, 10);
        if (isNaN(strength) || strength < 0) strength = 50;
        if (strength > 100) strength = 100;
        var nonDest = nonDestructive.value;

        // Bitmap can't convert directly to RGB; route through Grayscale first.
        if (doc.mode === DocumentMode.BITMAP) {
            doc.changeMode(ChangeMode.GRAYSCALE);
        }
        if (doc.mode !== DocumentMode.RGB) {
            doc.changeMode(ChangeMode.RGB);
        }

        var workLayer;
        if (nonDest) {
            // Stamp a merged copy on top so the original layer stack stays
            // intact. (Copy-merged overwrites the user's clipboard.)
            doc.selection.selectAll();
            // copy merged — composite of all visible layers; unavailable on
            // single-layer docs, where plain Copy is the same composite
            try { doc.selection.copy(true); } catch (eCm) { doc.selection.copy(); }
            workLayer = doc.paste();    // new layer at top
            doc.selection.deselect();
            workLayer.name = harmDrop.selection.text;
            workLayer.opacity = strength;
            doc.activeLayer = workLayer;
        } else {
            // Flatten for processing
            doc.flatten();
            workLayer = doc.activeLayer;
        }

        switch (harmIdx) {
            case 0: // Warm
                workLayer.adjustColorBalance([10, 0, -10], [15, 0, -15], [10, 5, -20], true);
                break;
            case 1: // Cool
                workLayer.adjustColorBalance([-10, 0, 10], [-10, 0, 15], [-5, 0, 20], true);
                break;
            case 2: // Desaturate + Warm
                workLayer.adjustBrightnessContrast(0, 10);
                workLayer.mixChannels([[90, 10, 0, 0], [5, 90, 5, 0], [0, 5, 85, 0]]);
                break;
            case 3: // Desaturate + Cool
                workLayer.adjustBrightnessContrast(0, 10);
                workLayer.mixChannels([[85, 5, 10, 0], [5, 90, 5, 0], [5, 10, 95, 0]]);
                break;
            case 4: // Vintage Film
                workLayer.adjustLevels(20, 240, 1.0, 0, 255);
                workLayer.adjustColorBalance([5, 0, -5], [10, 0, -10], [5, 5, -15], true);
                break;
            case 5: // High Key
                workLayer.adjustBrightnessContrast(20, -10);
                workLayer.adjustLevels(0, 255, 1.3, 0, 255);
                break;
            case 6: // Low Key
                workLayer.adjustBrightnessContrast(-20, 20);
                workLayer.adjustLevels(10, 245, 0.8, 0, 240);
                break;
            case 7: // Matte Film
                workLayer.adjustLevels(0, 255, 1.0, 20, 235);
                workLayer.adjustColorBalance([5, 0, -5], [0, -5, 5], [-5, 0, 10], true);
                break;
            case 8: // Cross-Process
                workLayer.mixChannels([[110, 0, -10, 0], [-10, 110, 0, 0], [0, -10, 110, 0]]);
                workLayer.adjustBrightnessContrast(5, 15);
                break;
        }

        alert("Applied: " + harmDrop.selection.text);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
