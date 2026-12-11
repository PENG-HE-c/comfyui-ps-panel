/*
 * AddTextWatermarkLayer.jsx
 * Adds a diagonal repeating text watermark across the entire canvas.
 * Non-destructive: creates a separate layer that can be toggled.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;
    var savedTypeUnits = app.preferences.typeUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.preferences.typeUnits = TypeUnits.POINTS;

        var doc = app.activeDocument;

        var dlg = new Window("dialog", "Add Text Watermark");

        var textPanel = dlg.add("panel", undefined, "Watermark Text");
        var textField = textPanel.add("edittext", undefined, "CONFIDENTIAL");
        textField.characters = 30;

        var stylePanel = dlg.add("panel", undefined, "Style");
        stylePanel.orientation = "column";
        stylePanel.alignChildren = ["left", "center"];

        var sizeGrp = stylePanel.add("group");
        sizeGrp.add("statictext", undefined, "Font size (pt):");
        var sizeField = sizeGrp.add("edittext", undefined, "48");
        sizeField.characters = 6;

        var opGrp = stylePanel.add("group");
        opGrp.add("statictext", undefined, "Opacity (%):");
        var opField = opGrp.add("edittext", undefined, "15");
        opField.characters = 6;

        var angleGrp = stylePanel.add("group");
        angleGrp.add("statictext", undefined, "Angle (\u00B0):");
        var angleField = angleGrp.add("edittext", undefined, "-45");
        angleField.characters = 6;

        var colorGrp = stylePanel.add("group");
        colorGrp.add("statictext", undefined, "Color:");
        var colorDrop = colorGrp.add("dropdownlist", undefined, ["Black", "White", "Red", "Gray"]);
        colorDrop.selection = 0;

        var spacingGrp = stylePanel.add("group");
        spacingGrp.add("statictext", undefined, "Spacing (px):");
        var spacingField = spacingGrp.add("edittext", undefined, "200");
        spacingField.characters = 6;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var wmText = textField.text;
        var fontSize = parseInt(sizeField.text, 10);
        var opacity = parseInt(opField.text, 10);
        var angle = parseInt(angleField.text, 10);
        var spacing = parseInt(spacingField.text, 10);

        // Validate inputs before modifying the document
        if (!wmText) {
            alert("Please enter watermark text.");
            return;
        }
        if (isNaN(fontSize) || fontSize <= 0) {
            alert("Font size must be a number greater than 0.");
            return;
        }
        if (isNaN(spacing) || spacing < 1) {
            alert("Spacing must be a number of at least 1 (px).");
            return;
        }
        if (isNaN(opacity)) { opacity = 15; }
        if (opacity < 0) { opacity = 0; }
        if (opacity > 100) { opacity = 100; }
        if (isNaN(angle)) { angle = 0; }

        var wmColor = new SolidColor();
        switch (colorDrop.selection.index) {
            case 0: wmColor.rgb.red = 0; wmColor.rgb.green = 0; wmColor.rgb.blue = 0; break;
            case 1: wmColor.rgb.red = 255; wmColor.rgb.green = 255; wmColor.rgb.blue = 255; break;
            case 2: wmColor.rgb.red = 255; wmColor.rgb.green = 0; wmColor.rgb.blue = 0; break;
            case 3: wmColor.rgb.red = 128; wmColor.rgb.green = 128; wmColor.rgb.blue = 128; break;
        }

        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        var maxDim = Math.max(docW, docH) * 1.5;

        // Create watermark group
        var wmGroup = doc.layerSets.add();
        wmGroup.name = "Watermark";
        wmGroup.opacity = opacity;

        // Create tiled text
        var stepY = fontSize + spacing;
        var numRows = Math.ceil(maxDim / stepY) + 2;
        var yStart = -maxDim / 4;

        // Repeat the text enough times to span the row. Rough average-glyph-width
        // heuristic: one unit is the text plus its 5-space gap; the row must span
        // 2x the doc width because it starts at -0.5x and is rotated.
        var unitW = (wmText.length + 5) * fontSize * 0.6;
        var repeats = Math.max(5, Math.min(60, Math.ceil((docW * 2) / unitW)));
        var rowText = wmText;
        for (var rep = 1; rep < repeats; rep++) {
            rowText += "     " + wmText;
        }

        for (var row = 0; row < numRows; row++) {
            var textLayer = wmGroup.artLayers.add();
            textLayer.kind = LayerKind.TEXT;
            var ti = textLayer.textItem;
            ti.contents = rowText;
            // A missing "ArialMT" must not abort and leave a partial group; fall
            // back to the first installed font (or the layer's default) instead.
            try {
                ti.font = "ArialMT";
            } catch (fontErr) {
                try { ti.font = app.fonts[0].postScriptName; } catch (fbErr) { /* leave default font */ }
            }
            ti.size = UnitValue(fontSize, "pt");
            ti.color = wmColor;
            ti.antiAliasMethod = AntiAlias.SMOOTH;
            ti.position = [UnitValue(-docW * 0.5, "px"), UnitValue(yStart + row * stepY, "px")];
        }

        // Rotate entire group
        if (angle !== 0) {
            wmGroup.rotate(angle, AnchorPosition.MIDDLECENTER);
        }

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.preferences.typeUnits = savedTypeUnits;
    }
})();
