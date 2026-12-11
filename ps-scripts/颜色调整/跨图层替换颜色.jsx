/*
 * ReplaceColorAcrossLayers.jsx
 * Replaces a specific color with another across all layers.
 * Useful for brand color updates or design revisions.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;
    var savedFg = app.foregroundColor; // color-range selection changes foreground; restore it later

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Replace Color Across Layers");

        var fromPanel = dlg.add("panel", undefined, "Find Color (RGB)");
        fromPanel.orientation = "row";
        fromPanel.add("statictext", undefined, "R:");
        var fromR = fromPanel.add("edittext", undefined, "255");
        fromR.characters = 4;
        fromPanel.add("statictext", undefined, "G:");
        var fromG = fromPanel.add("edittext", undefined, "0");
        fromG.characters = 4;
        fromPanel.add("statictext", undefined, "B:");
        var fromB = fromPanel.add("edittext", undefined, "0");
        fromB.characters = 4;

        var toPanel = dlg.add("panel", undefined, "Replace With (RGB)");
        toPanel.orientation = "row";
        toPanel.add("statictext", undefined, "R:");
        var toR = toPanel.add("edittext", undefined, "0");
        toR.characters = 4;
        toPanel.add("statictext", undefined, "G:");
        var toG = toPanel.add("edittext", undefined, "0");
        toG.characters = 4;
        toPanel.add("statictext", undefined, "B:");
        var toB = toPanel.add("edittext", undefined, "255");
        toB.characters = 4;

        var tolGrp = dlg.add("group");
        tolGrp.add("statictext", undefined, "Tolerance (0-200):");
        var tolField = tolGrp.add("edittext", undefined, "30");
        tolField.characters = 6;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.alignChildren = ["left", "center"];
        var textLayers = optPanel.add("checkbox", undefined, "Also update text layer colors");
        textLayers.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Replace", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var sourceColor = {
            r: parseInt(fromR.text, 10),
            g: parseInt(fromG.text, 10),
            b: parseInt(fromB.text, 10)
        };
        var rTo = parseInt(toR.text, 10), gTo = parseInt(toG.text, 10), bTo = parseInt(toB.text, 10);
        if (isNaN(sourceColor.r) || isNaN(sourceColor.g) || isNaN(sourceColor.b) ||
            isNaN(rTo) || isNaN(gTo) || isNaN(bTo) ||
            sourceColor.r < 0 || sourceColor.r > 255 ||
            sourceColor.g < 0 || sourceColor.g > 255 ||
            sourceColor.b < 0 || sourceColor.b > 255 ||
            rTo < 0 || rTo > 255 || gTo < 0 || gTo > 255 || bTo < 0 || bTo > 255) {
            alert("Enter valid RGB values (0-255) for both colors.");
            return;
        }
        var replacementColor = new SolidColor();
        replacementColor.rgb.red = rTo;
        replacementColor.rgb.green = gTo;
        replacementColor.rgb.blue = bTo;

        var tolerance = parseInt(tolField.text, 10);
        if (isNaN(tolerance) || tolerance < 0) tolerance = 30;
        if (tolerance > 200) tolerance = 200;
        var updateText = textLayers.value;

        var layerList = [];
        gatherLayers(doc, layerList);

        var replaced = 0;
        var skipped = 0;

        for (var i = 0; i < layerList.length; i++) {
            var lyr = layerList[i];

            // Handle text layers
            if (updateText && lyr.typename === "ArtLayer" && lyr.kind === LayerKind.TEXT) {
                try {
                    var tc = lyr.textItem.color;
                    if (colorMatch(tc.rgb.red, tc.rgb.green, tc.rgb.blue, sourceColor, tolerance)) {
                        lyr.textItem.color = replacementColor;
                        replaced++;
                    }
                } catch (e) { /* mixed fonts */ }
                continue;
            }

            // Handle normal raster layers
            if (lyr.typename === "ArtLayer" && lyr.kind === LayerKind.NORMAL) {
                // Color Range samples the composite of visible layers, not the
                // active layer alone — isolate this layer (plus its ancestor
                // groups) while sampling, then restore every layer's visibility.
                var visRecords = [];
                gatherVisibility(doc, visRecords);
                try {
                    try {
                        doc.activeLayer = lyr;

                        for (var v = 0; v < visRecords.length; v++) {
                            visRecords[v][0].visible = false;
                        }
                        lyr.visible = true;
                        var ancestor = lyr.parent;
                        while (ancestor && ancestor.typename === "LayerSet") {
                            ancestor.visible = true;
                            ancestor = ancestor.parent;
                        }

                        // Select by color range using the source color
                        var selectColor = new SolidColor();
                        selectColor.rgb.red = sourceColor.r;
                        selectColor.rgb.green = sourceColor.g;
                        selectColor.rgb.blue = sourceColor.b;

                        app.foregroundColor = selectColor;

                        // Use Select > Color Range via Action Manager
                        selectByColor(sourceColor, tolerance);

                        // Check if we have a selection
                        try {
                            var selBounds = doc.selection.bounds;
                            doc.selection.fill(replacementColor);
                            doc.selection.deselect();
                            replaced++;
                        } catch (noSel) {
                            // No matching pixels
                        }
                    } catch (layerErr) {
                        // Skip locked or incompatible layers
                        skipped++;
                    }
                } finally {
                    for (var v2 = 0; v2 < visRecords.length; v2++) {
                        try { visRecords[v2][0].visible = visRecords[v2][1]; } catch (eVis) {}
                    }
                }
            }
        }

        alert("Color replacement complete.\nModified " + replaced + " layers.\nSkipped " + skipped + " layers (locked or incompatible).");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.foregroundColor = savedFg; // restore the user's foreground color
    }

    function gatherLayers(container, result) {
        for (var i = 0; i < container.layers.length; i++) {
            if (container.layers[i].typename === "LayerSet") {
                // Recurse into sets but don't add the set itself to the result.
                gatherLayers(container.layers[i], result);
            } else {
                result.push(container.layers[i]);
            }
        }
    }

    function gatherVisibility(container, result) {
        // Record [layerRef, visible] for every layer AND layer set in the tree
        // so visibility can be restored exactly after per-layer isolation.
        for (var i = 0; i < container.layers.length; i++) {
            var l = container.layers[i];
            result.push([l, l.visible]);
            if (l.typename === "LayerSet") gatherVisibility(l, result);
        }
    }

    function colorMatch(r, g, b, target, tol) {
        return Math.abs(r - target.r) <= tol &&
               Math.abs(g - target.g) <= tol &&
               Math.abs(b - target.b) <= tol;
    }

    function selectByColor(color, fuzziness) {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(app.charIDToTypeID("Chnl"), app.charIDToTypeID("fsel"));
        desc.putReference(app.charIDToTypeID("null"), ref);

        var colorDesc = new ActionDescriptor();
        colorDesc.putInteger(app.stringIDToTypeID("fuzziness"), fuzziness);

        var minDesc = new ActionDescriptor();
        minDesc.putDouble(app.charIDToTypeID("Rd  "), color.r);
        minDesc.putDouble(app.charIDToTypeID("Grn "), color.g);
        minDesc.putDouble(app.charIDToTypeID("Bl  "), color.b);
        colorDesc.putObject(app.charIDToTypeID("Mnm "), app.charIDToTypeID("RGBC"), minDesc);

        var maxDesc = new ActionDescriptor();
        maxDesc.putDouble(app.charIDToTypeID("Rd  "), color.r);
        maxDesc.putDouble(app.charIDToTypeID("Grn "), color.g);
        maxDesc.putDouble(app.charIDToTypeID("Bl  "), color.b);
        colorDesc.putObject(app.charIDToTypeID("Mxm "), app.charIDToTypeID("RGBC"), maxDesc);

        desc.putObject(app.charIDToTypeID("T   "), app.charIDToTypeID("ClrR"), colorDesc);
        app.executeAction(app.charIDToTypeID("setd"), desc, DialogModes.NO);
    }
})();
