/*
 * ScaleTextToFit.jsx
 * Adjusts font size on text layers to fit within specified dimensions.
 * Works by iteratively adjusting size until text fits.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;
    var savedTypeUnits = app.preferences.typeUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.preferences.typeUnits = TypeUnits.POINTS;

        var activeLayer = doc.activeLayer;
        if (activeLayer.typename !== "ArtLayer" || activeLayer.kind !== LayerKind.TEXT) {
            alert("Active layer is not a text layer.");
            return;
        }

        var dlg = new Window("dialog", "Scale Text to Fit");

        var dimPanel = dlg.add("panel", undefined, "Target Dimensions");
        dimPanel.orientation = "column";
        dimPanel.alignChildren = ["left", "center"];
        var wGrp = dimPanel.add("group");
        wGrp.add("statictext", undefined, "Max width (px):");
        var maxWField = wGrp.add("edittext", undefined, Math.round(doc.width.as("px")).toString());
        maxWField.characters = 8;
        var hGrp = dimPanel.add("group");
        hGrp.add("statictext", undefined, "Max height (px):");
        var maxHField = hGrp.add("edittext", undefined, Math.round(doc.height.as("px")).toString());
        maxHField.characters = 8;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.alignChildren = ["left", "center"];
        var minGrp = optPanel.add("group");
        minGrp.add("statictext", undefined, "Min font size (pt):");
        var minField = minGrp.add("edittext", undefined, "6");
        minField.characters = 6;
        var maxGrp = optPanel.add("group");
        maxGrp.add("statictext", undefined, "Max font size (pt):");
        var maxFieldSize = maxGrp.add("edittext", undefined, "200");
        maxFieldSize.characters = 6;

        var applyAll = dlg.add("checkbox", undefined, "Apply to all text layers");
        applyAll.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Scale", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var maxWidth = parseInt(maxWField.text, 10);
        var maxHeight = parseInt(maxHField.text, 10);
        var minFontSize = parseInt(minField.text, 10);
        var maxFontSize = parseInt(maxFieldSize.text, 10);

        // Validate numeric inputs before scaling any layers
        if (isNaN(maxWidth) || maxWidth <= 0 || isNaN(maxHeight) || maxHeight <= 0) {
            alert("Max width and max height must be numbers greater than 0.");
            return;
        }
        if (isNaN(minFontSize) || minFontSize <= 0 || isNaN(maxFontSize) || maxFontSize <= 0) {
            alert("Min and max font size must be numbers greater than 0.");
            return;
        }
        if (minFontSize > maxFontSize) {
            alert("Min font size must be less than or equal to max font size.");
            return;
        }

        var layers = [];
        if (applyAll.value) {
            gatherTextLayers(doc, layers);
        } else {
            layers.push(activeLayer);
        }

        var scaled = 0;
        var failed = 0;
        for (var i = 0; i < layers.length; i++) {
            // A locked or empty text layer throws mid-fit; skip it and keep going.
            try {
                if (fitTextToSize(layers[i], maxWidth, maxHeight, minFontSize, maxFontSize)) {
                    scaled++;
                }
            } catch (fitErr) {
                failed++;
            }
        }

        var summary = "Scaled " + scaled + " text layers.";
        if (failed > 0) summary += "\nFailed (locked/empty): " + failed;
        alert(summary);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.preferences.typeUnits = savedTypeUnits;
    }

    function fitTextToSize(layer, maxW, maxH, minSize, maxSize) {
        // NOTE: layer.bounds reflects the rendered pixel bounds, which include any
        // layer effects (stroke, drop shadow, etc.) and, for paragraph (area) text,
        // are constrained by the fixed text box width rather than the natural glyph
        // extent. As a result this fit is approximate: effects can make text seem
        // larger than the glyphs, and paragraph text wraps to the box instead of
        // growing in width. Treat the resulting size as a best effort.
        var ti = layer.textItem;
        // Reading .size throws on mixed-size text, but those layers can still be
        // scaled (assignment unifies the size) — treat the start size as unknown.
        var startSize = null;
        try { startSize = ti.size.as("pt"); } catch (eSz) {}
        var low = minSize;
        var high = maxSize;
        var bestSize = low;

        // Binary search for best fit
        while (low <= high) {
            var mid = Math.floor((low + high) / 2);
            ti.size = UnitValue(mid, "pt");

            var bounds = layer.bounds;
            var textW = bounds[2].as("px") - bounds[0].as("px");
            var textH = bounds[3].as("px") - bounds[1].as("px");

            if (textW <= maxW && textH <= maxH) {
                bestSize = mid;
                low = mid + 1;
            } else {
                high = mid - 1;
            }
        }

        ti.size = UnitValue(bestSize, "pt");
        // Only report the layer as scaled when the size actually changed
        // (unknown start size counts as changed — the sizes were just unified).
        return startSize === null || bestSize !== startSize;
    }

    function gatherTextLayers(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            var lyr = container.layers[i];
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                result.push(lyr);
            } else if (lyr.typename === "LayerSet") {
                gatherTextLayers(lyr, result);
            }
        }
    }
})();
