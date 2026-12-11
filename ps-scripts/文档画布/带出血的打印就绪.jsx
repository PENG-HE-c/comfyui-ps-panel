/*
 * PrintReadyWithBleed.jsx
 * Sets up a print-ready document with bleed, trim marks area, and safety zone.
 * Creates guide layers showing bleed, trim, and safe areas.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;
    var savedBgColor = app.backgroundColor;
    var bgChanged = false;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Print-Ready Setup with Bleed");

        var bleedPanel = dlg.add("panel", undefined, "Bleed Size");
        bleedPanel.orientation = "row";
        bleedPanel.add("statictext", undefined, "Bleed:");
        var bleedField = bleedPanel.add("edittext", undefined, "3");
        bleedField.characters = 5;
        var bleedUnit = bleedPanel.add("dropdownlist", undefined, ["mm", "inches", "px"]);
        bleedUnit.selection = 0;

        var safePanel = dlg.add("panel", undefined, "Safety Margin");
        safePanel.orientation = "row";
        safePanel.add("statictext", undefined, "Safety:");
        var safeField = safePanel.add("edittext", undefined, "5");
        safeField.characters = 5;
        var safeUnit = safePanel.add("dropdownlist", undefined, ["mm", "inches", "px"]);
        safeUnit.selection = 0;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];
        var expandCanvas = optPanel.add("checkbox", undefined, "Expand canvas to include bleed");
        expandCanvas.value = true;
        var addGuides = optPanel.add("checkbox", undefined, "Add trim and safety guides");
        addGuides.value = true;
        var addVisualGuides = optPanel.add("checkbox", undefined, "Create visual guide layers");
        addVisualGuides.value = true;
        var flattenFirst = optPanel.add("checkbox", undefined, "Flatten document first");
        flattenFirst.value = false;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Setup", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var res = doc.resolution;
        var bleedVal = parseFloat(bleedField.text);
        var safeVal = parseFloat(safeField.text);

        if (isNaN(bleedVal) || bleedVal < 0 || isNaN(safeVal) || safeVal < 0) {
            alert("Please enter valid non-negative numbers for the bleed and safety values.");
            return;
        }

        // Convert to pixels
        var bleedPx = convertToPixels(bleedVal, bleedUnit.selection.text, res);
        var safePx = convertToPixels(safeVal, safeUnit.selection.text, res);

        if (flattenFirst.value) doc.flatten();

        var origW = doc.width.as("px");
        var origH = doc.height.as("px");

        // Expand canvas for bleed
        if (expandCanvas.value) {
            // On Background-layer docs the extension fills with the ambient
            // background color; print bleed conventionally extends white
            // unless the artwork is extended manually, so force white.
            app.backgroundColor = makeSolidColor(255, 255, 255);
            bgChanged = true;
            var newW = origW + bleedPx * 2;
            var newH = origH + bleedPx * 2;
            doc.resizeCanvas(UnitValue(newW, "px"), UnitValue(newH, "px"), AnchorPosition.MIDDLECENTER);
        }

        var currentW = doc.width.as("px");
        var currentH = doc.height.as("px");

        // Add guides
        if (addGuides.value) {
            // Trim guides
            doc.guides.add(Direction.VERTICAL, UnitValue(bleedPx, "px"));
            doc.guides.add(Direction.VERTICAL, UnitValue(currentW - bleedPx, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(bleedPx, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(currentH - bleedPx, "px"));

            // Safety guides
            doc.guides.add(Direction.VERTICAL, UnitValue(bleedPx + safePx, "px"));
            doc.guides.add(Direction.VERTICAL, UnitValue(currentW - bleedPx - safePx, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(bleedPx + safePx, "px"));
            doc.guides.add(Direction.HORIZONTAL, UnitValue(currentH - bleedPx - safePx, "px"));
        }

        // Create visual guide layers
        if (addVisualGuides.value) {
            var guideGroup = doc.layerSets.add();
            guideGroup.name = "Print Guides (delete before print)";

            // Bleed zone (red) - selection.stroke throws on widths of 0 or > 250 px,
            // so skip when there is no bleed and clamp the stroke width
            if (bleedPx >= 1) {
                var strokeW = Math.max(1, Math.min(250, Math.round(bleedPx)));
                createRectangleOutline(doc, guideGroup, "Bleed Line", 0, 0, currentW, currentH,
                                        strokeW, makeSolidColor(255, 0, 0), 50);
            }

            // Trim line (cyan)
            createRectangleOutline(doc, guideGroup, "Trim Line", bleedPx, bleedPx,
                                    currentW - bleedPx, currentH - bleedPx, 1, makeSolidColor(0, 200, 200), 70);

            // Safety zone (green)
            createRectangleOutline(doc, guideGroup, "Safety Zone", bleedPx + safePx, bleedPx + safePx,
                                    currentW - bleedPx - safePx, currentH - bleedPx - safePx, 1, makeSolidColor(0, 200, 0), 50);
        }

        alert("Print-ready setup complete.\n" +
              "Bleed: " + bleedVal + bleedUnit.selection.text + " (" + Math.round(bleedPx) + "px)\n" +
              "Safety: " + safeVal + safeUnit.selection.text + " (" + Math.round(safePx) + "px)\n" +
              "Final size: " + Math.round(currentW) + " x " + Math.round(currentH) + " px");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        if (bgChanged) app.backgroundColor = savedBgColor;
        app.preferences.rulerUnits = savedUnits;
    }

    function convertToPixels(val, unit, dpi) {
        switch (unit) {
            case "mm": return val * dpi / 25.4;
            case "inches": return val * dpi;
            case "px": return val;
            default: return val;
        }
    }

    function createRectangleOutline(doc, parentGroup, name, x1, y1, x2, y2, width, color, opacity) {
        var layer = parentGroup.artLayers.add();
        layer.name = name;
        layer.opacity = opacity;
        doc.activeLayer = layer;

        // Draw rectangle using selection and stroke
        var region = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
        doc.selection.select(region);
        doc.selection.stroke(color, width, StrokeLocation.INSIDE, ColorBlendMode.NORMAL, 100);
        doc.selection.deselect();
    }

    function makeSolidColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = r; c.rgb.green = g; c.rgb.blue = b;
        return c;
    }
})();
