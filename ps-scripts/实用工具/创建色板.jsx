/*
 * CreateColorSwatches.jsx
 * Creates a visual color swatch document from a list of hex colors.
 * Useful for design documentation and style guides.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedTypeUnits = app.preferences.typeUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;
        app.preferences.typeUnits = TypeUnits.POINTS;

        var dlg = new Window("dialog", "Create Color Swatches");

        var colorPanel = dlg.add("panel", undefined, "Colors (one hex per line)");
        var colorField = colorPanel.add("edittext", undefined,
            "#FF5733\n#33FF57\n#3357FF\n#FF33F5\n#33FFF5\n#F5FF33\n#333333\n#CCCCCC",
            { multiline: true });
        colorField.preferredSize = [300, 150];

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];
        var swatchGrp = optPanel.add("group");
        swatchGrp.add("statictext", undefined, "Swatch size (px):");
        var swatchField = swatchGrp.add("edittext", undefined, "150");
        swatchField.characters = 6;
        var colGrp = optPanel.add("group");
        colGrp.add("statictext", undefined, "Columns:");
        var colField = colGrp.add("edittext", undefined, "4");
        colField.characters = 4;
        var labelChk = optPanel.add("checkbox", undefined, "Show color labels");
        labelChk.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var colorText = colorField.text;
        var swatchSize = parseInt(swatchField.text, 10);
        var cols = parseInt(colField.text, 10);
        var showLabels = labelChk.value;
        if (isNaN(swatchSize) || swatchSize < 1) { alert("Enter a valid swatch size (px)."); return; }
        if (isNaN(cols) || cols < 1) { alert("Enter a valid number of columns (>= 1)."); return; }

        var lines = colorText.split(/[\r\n]+/);
        var colors = [];
        for (var i = 0; i < lines.length; i++) {
            var hex = lines[i].replace(/^\s+|\s+$/g, "").replace(/^#/, "");
            if (hex.match(/^[0-9A-Fa-f]{6}$/)) {
                colors.push(hex.toUpperCase());
            }
        }

        if (colors.length === 0) { alert("No valid hex colors found."); return; }

        var labelHeight = showLabels ? 30 : 0;
        var padding = 10;
        var rows = Math.ceil(colors.length / cols);
        var docW = cols * swatchSize + (cols + 1) * padding;
        var docH = rows * (swatchSize + labelHeight) + (rows + 1) * padding;

        var swatchDoc = app.documents.add(
            UnitValue(docW, "px"), UnitValue(docH, "px"),
            72, "Color Swatches", NewDocumentMode.RGB, DocumentFill.WHITE
        );

        for (var c = 0; c < colors.length; c++) {
            var col = c % cols;
            var row = Math.floor(c / cols);
            var x = padding + col * (swatchSize + padding);
            var y = padding + row * (swatchSize + labelHeight + padding);

            var rgb = hexToRgb(colors[c]);
            var fillColor = new SolidColor();
            fillColor.rgb.red = rgb.r;
            fillColor.rgb.green = rgb.g;
            fillColor.rgb.blue = rgb.b;

            // Create swatch layer
            var swatchLayer = swatchDoc.artLayers.add();
            swatchLayer.name = "#" + colors[c];
            swatchDoc.activeLayer = swatchLayer;

            var region = [[x, y], [x + swatchSize, y], [x + swatchSize, y + swatchSize], [x, y + swatchSize]];
            swatchDoc.selection.select(region);
            swatchDoc.selection.fill(fillColor);
            swatchDoc.selection.deselect();

            // Add label
            if (showLabels) {
                var labelLayer = swatchDoc.artLayers.add();
                labelLayer.kind = LayerKind.TEXT;
                var ti = labelLayer.textItem;
                ti.contents = "#" + colors[c];
                ti.size = UnitValue(10, "pt");
                try { ti.font = "ArialMT"; } catch (eFont) { /* fall back to the default font */ }
                ti.justification = Justification.CENTER;
                // textItem.color returns a COPY — channel writes on it are discarded.
                // Build the color first, then assign it.
                var labelColor = new SolidColor();
                labelColor.rgb.red = 50; labelColor.rgb.green = 50; labelColor.rgb.blue = 50;
                ti.color = labelColor;
                ti.position = [UnitValue(x + swatchSize / 2, "px"), UnitValue(y + swatchSize + 20, "px")];
            }
        }

        alert("Created " + colors.length + " color swatches.");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        app.preferences.typeUnits = savedTypeUnits;
    }

    function hexToRgb(hex) {
        return {
            r: parseInt(hex.substring(0, 2), 16),
            g: parseInt(hex.substring(2, 4), 16),
            b: parseInt(hex.substring(4, 6), 16)
        };
    }
})();
