/*
 * ColorPaletteExtractor.jsx
 * Extracts dominant colors from the current document.
 * Creates a color swatch layer and exports color values.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var doc = app.activeDocument;

        var dlg = new Window("dialog", "Color Palette Extractor");

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];

        var numGrp = optPanel.add("group");
        numGrp.add("statictext", undefined, "Number of colors:");
        var numField = numGrp.add("edittext", undefined, "8");
        numField.characters = 4;

        var sampleGrp = optPanel.add("group");
        sampleGrp.add("statictext", undefined, "Sample method:");
        var sampleDrop = sampleGrp.add("dropdownlist", undefined, [
            "Grid sampling", "Random sampling"
        ]);
        sampleDrop.selection = 0;

        var swatchSize = optPanel.add("group");
        swatchSize.add("statictext", undefined, "Swatch size (px):");
        var swatchField = swatchSize.add("edittext", undefined, "80");
        swatchField.characters = 6;

        var createSwatch = optPanel.add("checkbox", undefined, "Create swatch layer");
        createSwatch.value = true;
        var exportValues = optPanel.add("checkbox", undefined, "Export color values to file");
        exportValues.value = true;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Extract", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var numColors = parseInt(numField.text, 10);
        var useGrid = (sampleDrop.selection.index === 0);
        var swatchPx = parseInt(swatchField.text, 10);
        var doCreateSwatch = createSwatch.value;
        var doExport = exportValues.value;
        if (isNaN(numColors) || numColors < 1) { alert("Enter a valid number of colors (>= 1)."); return; }
        // The sampler-based approach costs ~20 color-sampler round-trips per
        // requested color (O(numColors*20)); the clamp bounds the runtime.
        if (numColors > 32) numColors = 32;
        if (isNaN(swatchPx) || swatchPx < 1) swatchPx = 80;

        // Sample colors
        var flatDoc = doc.duplicate("ColorSample");
        flatDoc.flatten();

        // Reduce to get dominant colors (posterize approach)
        // Bitmap can't convert directly to RGB; route through Grayscale first.
        if (flatDoc.mode === DocumentMode.BITMAP) flatDoc.changeMode(ChangeMode.GRAYSCALE);
        flatDoc.changeMode(ChangeMode.RGB);

        var sampledColors = sampleColors(flatDoc, numColors, useGrid);
        flatDoc.close(SaveOptions.DONOTSAVECHANGES);

        // Remove near-duplicates and sort by brightness
        var uniqueColors = removeDuplicates(sampledColors, 30);
        uniqueColors.sort(function (a, b) {
            return (a.r * 0.299 + a.g * 0.587 + a.b * 0.114) - (b.r * 0.299 + b.g * 0.587 + b.b * 0.114);
        });

        // Limit to requested count
        while (uniqueColors.length > numColors) uniqueColors.pop();

        // Create swatch layer (requires RGB — swatch colors would be reinterpreted in CMYK/Gray/Indexed)
        if (doCreateSwatch && uniqueColors.length > 0 && doc.mode !== DocumentMode.RGB) {
            alert("Swatch layer skipped: the document must be RGB to add swatches with correct colors.");
        }
        if (doCreateSwatch && uniqueColors.length > 0 && doc.mode === DocumentMode.RGB) {
            // Clamp the swatch size so the strip fits inside the canvas width.
            swatchPx = Math.min(swatchPx, Math.floor(doc.width.as("px") / uniqueColors.length));
            var yStart = doc.height.as("px") - swatchPx - 20;
            if (swatchPx < 4 || yStart < 0) {
                alert("Swatch layer skipped: the document is too small to fit the swatch strip.");
            } else {
                var swatchGroup = doc.layerSets.add();
                swatchGroup.name = "Color Palette";

                var totalWidth = uniqueColors.length * swatchPx;
                var xStart = (doc.width.as("px") - totalWidth) / 2;

                for (var i = 0; i < uniqueColors.length; i++) {
                    var swatchLayer = swatchGroup.artLayers.add();
                    swatchLayer.name = rgbToHex(uniqueColors[i].r, uniqueColors[i].g, uniqueColors[i].b);
                    doc.activeLayer = swatchLayer;

                    var x1 = xStart + i * swatchPx;
                    var x2 = x1 + swatchPx;
                    var region = [[x1, yStart], [x2, yStart], [x2, yStart + swatchPx], [x1, yStart + swatchPx]];
                    doc.selection.select(region);

                    var fillColor = new SolidColor();
                    fillColor.rgb.red = uniqueColors[i].r;
                    fillColor.rgb.green = uniqueColors[i].g;
                    fillColor.rgb.blue = uniqueColors[i].b;
                    doc.selection.fill(fillColor);
                    doc.selection.deselect();
                }
            }
        }

        // Export values
        if (doExport && uniqueColors.length > 0) {
            var report = "Color Palette for: " + doc.name + "\n";
            report += "Extracted: " + new Date().toString() + "\n\n";
            report += "HEX\t\tRGB\t\t\tHSB\n";
            report += "---\t\t---\t\t\t---\n";

            for (var j = 0; j < uniqueColors.length; j++) {
                var c = uniqueColors[j];
                var hex = rgbToHex(c.r, c.g, c.b);
                var hsb = rgbToHsb(c.r, c.g, c.b);
                report += hex + "\t\trgb(" + c.r + "," + c.g + "," + c.b + ")\t\t" +
                          "hsb(" + hsb.h + "," + hsb.s + "%," + hsb.b + "%)\n";
            }

            var saveFile = File.saveDialog("Save color palette", "Text:*.txt");
            if (saveFile) {
                // File.open returns false on failure, no throw.
                saveFile.encoding = "UTF-8";
                if (!saveFile.open("w")) {
                    alert("Could not write file:\n" + saveFile.fsName);
                } else {
                    saveFile.write(report);
                    saveFile.close();
                }
            }
        }

        // Show summary
        var summary = "Extracted " + uniqueColors.length + " colors:\n\n";
        for (var k = 0; k < uniqueColors.length; k++) {
            summary += rgbToHex(uniqueColors[k].r, uniqueColors[k].g, uniqueColors[k].b) +
                       "  rgb(" + uniqueColors[k].r + "," + uniqueColors[k].g + "," + uniqueColors[k].b + ")\n";
        }
        alert(summary);

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    function sampleColors(doc, count, useGrid) {
        var w = doc.width.as("px");
        var h = doc.height.as("px");
        var colors = [];
        var numSamples = count * 20; // Oversample

        if (useGrid) {
            var gridSize = Math.ceil(Math.sqrt(numSamples));
            var stepX = w / gridSize;
            var stepY = h / gridSize;
            for (var gy = 0; gy < gridSize; gy++) {
                for (var gx = 0; gx < gridSize; gx++) {
                    var sx = Math.floor(stepX * gx + stepX / 2);
                    var sy = Math.floor(stepY * gy + stepY / 2);
                    var c = samplePixel(doc, sx, sy);
                    if (c) colors.push(c);
                }
            }
        } else {
            for (var r = 0; r < numSamples; r++) {
                var rx = Math.floor(Math.random() * w);
                var ry = Math.floor(Math.random() * h);
                var rc = samplePixel(doc, rx, ry);
                if (rc) colors.push(rc);
            }
        }
        return colors;
    }

    function samplePixel(doc, x, y) {
        try {
            var sampler = doc.colorSamplers.add([UnitValue(x, "px"), UnitValue(y, "px")]);
            var color = {
                r: Math.round(sampler.color.rgb.red),
                g: Math.round(sampler.color.rgb.green),
                b: Math.round(sampler.color.rgb.blue)
            };
            sampler.remove();
            return color;
        } catch (e) {
            return null;
        }
    }

    function removeDuplicates(colors, threshold) {
        var unique = [];
        for (var i = 0; i < colors.length; i++) {
            var isDuplicate = false;
            for (var j = 0; j < unique.length; j++) {
                var dist = Math.sqrt(
                    Math.pow(colors[i].r - unique[j].r, 2) +
                    Math.pow(colors[i].g - unique[j].g, 2) +
                    Math.pow(colors[i].b - unique[j].b, 2)
                );
                if (dist < threshold) { isDuplicate = true; break; }
            }
            if (!isDuplicate) unique.push(colors[i]);
        }
        return unique;
    }

    function rgbToHex(r, g, b) {
        return "#" + toHex(r) + toHex(g) + toHex(b);
    }

    function toHex(n) {
        var hex = n.toString(16).toUpperCase();
        return hex.length === 1 ? "0" + hex : hex;
    }

    function rgbToHsb(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var max = Math.max(r, g, b), min = Math.min(r, g, b);
        var h, s, v = max;
        var d = max - min;
        s = max === 0 ? 0 : d / max;
        if (max === min) { h = 0; }
        else {
            switch (max) {
                case r: h = (g - b) / d + (g < b ? 6 : 0); break;
                case g: h = (b - r) / d + 2; break;
                case b: h = (r - g) / d + 4; break;
            }
            h /= 6;
        }
        return { h: Math.round(h * 360), s: Math.round(s * 100), b: Math.round(v * 100) };
    }
})();
