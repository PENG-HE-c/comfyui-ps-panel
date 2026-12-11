/*
 * SpriteSheetGenerator.jsx
 * Generates a sprite sheet from layers in the current document.
 * Arranges layers in a grid with optional JSON/CSS data output.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;
    var savedDialogMode = app.displayDialogs;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.displayDialogs = DialogModes.NO;

        var doc = app.activeDocument;

        var dlg = new Window("dialog", "Sprite Sheet Generator");

        var layoutPanel = dlg.add("panel", undefined, "Layout");
        layoutPanel.orientation = "column";
        layoutPanel.alignChildren = ["left", "center"];
        var colGrp = layoutPanel.add("group");
        colGrp.add("statictext", undefined, "Columns:");
        var colField = colGrp.add("edittext", undefined, "4");
        colField.characters = 4;
        var padGrp = layoutPanel.add("group");
        padGrp.add("statictext", undefined, "Padding (px):");
        var padField = padGrp.add("edittext", undefined, "2");
        padField.characters = 4;

        var sizePanel = dlg.add("panel", undefined, "Cell Size");
        sizePanel.orientation = "column";
        sizePanel.alignChildren = ["left", "center"];
        var autoSize = sizePanel.add("radiobutton", undefined, "Auto (largest layer dimensions)");
        var manualSize = sizePanel.add("radiobutton", undefined, "Manual:");
        autoSize.value = true;
        var cellGrp = sizePanel.add("group");
        cellGrp.add("statictext", undefined, "W:");
        var cellWField = cellGrp.add("edittext", undefined, "64");
        cellWField.characters = 6;
        cellGrp.add("statictext", undefined, "H:");
        var cellHField = cellGrp.add("edittext", undefined, "64");
        cellHField.characters = 6;

        var outputPanel = dlg.add("panel", undefined, "Output");
        outputPanel.orientation = "column";
        outputPanel.alignChildren = ["left", "center"];
        var jsonChk = outputPanel.add("checkbox", undefined, "Generate JSON data file");
        jsonChk.value = true;
        var cssChk = outputPanel.add("checkbox", undefined, "Generate CSS file");
        cssChk.value = false;

        var destPanel = dlg.add("panel", undefined, "Save To");
        destPanel.orientation = "row";
        var destField = destPanel.add("edittext", undefined,
            (function () { try { return doc.path.fsName; } catch (eP) { return Folder.desktop.fsName; } })());
        destField.characters = 35;
        var destBtn = destPanel.add("button", undefined, "...");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Generate", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        destBtn.onClick = function () { var f = Folder.selectDialog("Save to"); if (f) destField.text = f.fsName; };

        if (dlg.show() !== 1) return;

        var cols = parseInt(colField.text, 10);
        var padding = parseInt(padField.text, 10);
        var useAutoSize = autoSize.value;
        var cellW = parseInt(cellWField.text, 10);
        var cellH = parseInt(cellHField.text, 10);
        var generateJson = jsonChk.value;
        var generateCss = cssChk.value;
        var outputDir = new Folder(destField.text);
        if (!outputDir.exists) outputDir.create();

        if (isNaN(cols) || cols < 1) { alert("Enter a valid number of columns (>= 1)."); return; }
        if (isNaN(padding) || padding < 0) padding = 0;
        if (!useAutoSize && (isNaN(cellW) || cellW < 1 || isNaN(cellH) || cellH < 1)) {
            alert("Enter a valid cell width and height (>= 1 px).");
            return;
        }

        // Collect visible layers. Only normal (raster) layers are usable:
        // adjustment/text/fill layers cannot be copy()'d as sprites, and
        // skipping them here keeps the grid math counting real sprites only.
        var layers = [];
        for (var i = 0; i < doc.artLayers.length; i++) {
            if (doc.artLayers[i].visible && !doc.artLayers[i].isBackgroundLayer &&
                doc.artLayers[i].kind === LayerKind.NORMAL) {
                layers.push(doc.artLayers[i]);
            }
        }

        if (layers.length === 0) { alert("No visible layers to process."); return; }

        // Calculate cell size
        if (useAutoSize) {
            cellW = 0;
            cellH = 0;
            for (var j = 0; j < layers.length; j++) {
                var b = layers[j].bounds;
                var lw = b[2].as("px") - b[0].as("px");
                var lh = b[3].as("px") - b[1].as("px");
                if (lw > cellW) cellW = Math.ceil(lw);
                if (lh > cellH) cellH = Math.ceil(lh);
            }
        }

        var rows = Math.ceil(layers.length / cols);
        var sheetW = cols * (cellW + padding) + padding;
        var sheetH = rows * (cellH + padding) + padding;

        // Create sprite sheet document
        var spriteDoc = app.documents.add(
            UnitValue(sheetW, "px"), UnitValue(sheetH, "px"),
            72, "SpriteSheet", NewDocumentMode.RGB, DocumentFill.TRANSPARENT
        );

        var spriteData = [];
        var skippedSprites = 0;

        // Everything below runs with the temporary spriteDoc open; close it in
        // finally so an error mid-run does not leave the document behind.
        try {
            for (var k = 0; k < layers.length; k++) {
                var col = k % cols;
                var row = Math.floor(k / cols);
                var xPos = padding + col * (cellW + padding);
                var yPos = padding + row * (cellH + padding);

                try {
                    // Copy layer to sprite sheet
                    app.activeDocument = doc;
                    doc.activeLayer = layers[k];
                    layers[k].copy();

                    app.activeDocument = spriteDoc;
                    spriteDoc.paste();
                    var pastedLayer = spriteDoc.activeLayer;
                    pastedLayer.name = layers[k].name;

                    // Position the pasted layer
                    var pasteBounds = pastedLayer.bounds;
                    var pastedW = pasteBounds[2].as("px") - pasteBounds[0].as("px");
                    var pastedH = pasteBounds[3].as("px") - pasteBounds[1].as("px");
                    var centerX = (cellW - pastedW) / 2;
                    var centerY = (cellH - pastedH) / 2;
                    // In MANUAL cell-size mode a layer can be larger than the cell; the
                    // centering term then goes negative and the sprite overlaps the
                    // previous cell / padding. Clamp the centering offset to >= 0 so the
                    // sprite stays anchored at the cell's top-left instead.
                    if (!useAutoSize) {
                        if (centerX < 0) centerX = 0;
                        if (centerY < 0) centerY = 0;
                    }
                    var offsetX = xPos - pasteBounds[0].as("px") + centerX;
                    var offsetY = yPos - pasteBounds[1].as("px") + centerY;
                    pastedLayer.translate(UnitValue(offsetX, "px"), UnitValue(offsetY, "px"));

                    spriteData.push({
                        name: layers[k].name,
                        x: xPos,
                        y: yPos,
                        w: cellW,
                        h: cellH
                    });
                } catch (eSprite) {
                    // A layer whose pixels cannot be copied (e.g. empty) would
                    // otherwise abort the whole run; skip it and keep going.
                    skippedSprites++;
                }
            }

            // Save sprite sheet. Do NOT flatten first — flatten() fills
            // transparency with white; PNG saveAs composites the layers itself
            // and preserves the alpha channel.
            var baseName = doc.name.replace(/\.[^.]+$/, "") + "_spritesheet";
            var pngFile = new File(outputDir.fsName + "/" + baseName + ".png");
            var pngOpts = new PNGSaveOptions();
            pngOpts.compression = 6;
            spriteDoc.saveAs(pngFile, pngOpts, true);

            // Generate JSON
            if (generateJson) {
                var jsonStr = '{\n  "frames": [\n';
                for (var m = 0; m < spriteData.length; m++) {
                    var sd = spriteData[m];
                    jsonStr += '    { "name": "' + jsonEscape(sd.name) + '", "x": ' + sd.x +
                               ', "y": ' + sd.y + ', "w": ' + sd.w + ', "h": ' + sd.h + ' }';
                    if (m < spriteData.length - 1) jsonStr += ",";
                    jsonStr += "\n";
                }
                jsonStr += '  ],\n  "meta": { "image": "' + jsonEscape(baseName) + '.png", "size": { "w": ' +
                           sheetW + ', "h": ' + sheetH + ' } }\n}';

                var jsonFile = new File(outputDir.fsName + "/" + baseName + ".json");
                jsonFile.encoding = "UTF-8";
                // File.open returns false on failure, no throw.
                if (!jsonFile.open("w")) {
                    alert("Could not write file:\n" + jsonFile.fsName);
                    return;
                }
                jsonFile.write(jsonStr);
                jsonFile.close();
            }

            // Generate CSS
            if (generateCss) {
                var cssStr = "/* Sprite Sheet CSS */\n";
                cssStr += ".sprite { background-image: url('" + baseName + ".png'); background-repeat: no-repeat; display: inline-block; }\n\n";
                for (var n = 0; n < spriteData.length; n++) {
                    var sd2 = spriteData[n];
                    var className = sd2.name.replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
                    cssStr += ".sprite-" + className + " { width: " + sd2.w + "px; height: " + sd2.h +
                              "px; background-position: -" + sd2.x + "px -" + sd2.y + "px; }\n";
                }

                var cssFile = new File(outputDir.fsName + "/" + baseName + ".css");
                cssFile.encoding = "UTF-8";
                // File.open returns false on failure, no throw.
                if (!cssFile.open("w")) {
                    alert("Could not write file:\n" + cssFile.fsName);
                    return;
                }
                cssFile.write(cssStr);
                cssFile.close();
            }
        } finally {
            spriteDoc.close(SaveOptions.DONOTSAVECHANGES);
        }

        alert("Sprite sheet generated:\n" + spriteData.length + " sprites in " + cols + "x" + rows + " grid.\n" +
              "Sheet size: " + sheetW + "x" + sheetH + "px" +
              (skippedSprites > 0 ? "\nSkipped " + skippedSprites + " layer(s) that could not be copied." : ""));

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.displayDialogs = savedDialogMode;
    }

    // Escape a layer name for safe inclusion in the JSON string.
    function jsonEscape(s) {
        return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n\t]/g, " ");
    }
})();
