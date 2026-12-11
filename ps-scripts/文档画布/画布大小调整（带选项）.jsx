/*
 * CanvasResizeWithOptions.jsx
 * Resizes the canvas with precise control over anchor position,
 * background fill, and relative/absolute sizing.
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

        var currentW = Math.round(doc.width.as("px"));
        var currentH = Math.round(doc.height.as("px"));

        var dlg = new Window("dialog", "Canvas Resize with Options");

        dlg.add("statictext", undefined, "Current size: " + currentW + " x " + currentH + " px");

        var modePanel = dlg.add("panel", undefined, "Mode");
        var absRadio = modePanel.add("radiobutton", undefined, "Absolute (set final size)");
        var relRadio = modePanel.add("radiobutton", undefined, "Relative (add/subtract pixels)");
        absRadio.value = true;

        var sizePanel = dlg.add("panel", undefined, "Size");
        sizePanel.orientation = "column";
        sizePanel.alignChildren = ["left", "center"];
        var wGrp = sizePanel.add("group");
        wGrp.add("statictext", undefined, "Width:");
        var wField = wGrp.add("edittext", undefined, currentW.toString());
        wField.characters = 8;
        wGrp.add("statictext", undefined, "px");
        var hGrp = sizePanel.add("group");
        hGrp.add("statictext", undefined, "Height:");
        var hField = hGrp.add("edittext", undefined, currentH.toString());
        hField.characters = 8;
        hGrp.add("statictext", undefined, "px");

        var anchorPanel = dlg.add("panel", undefined, "Anchor Position");
        var anchorDrop = anchorPanel.add("dropdownlist", undefined, [
            "Top Left", "Top Center", "Top Right",
            "Middle Left", "Center", "Middle Right",
            "Bottom Left", "Bottom Center", "Bottom Right"
        ]);
        anchorDrop.selection = 4;

        var bgPanel = dlg.add("panel", undefined, "Background Fill");
        var bgDrop = bgPanel.add("dropdownlist", undefined, [
            "Transparent", "White", "Black", "Foreground Color",
            "Background Color", "Custom"
        ]);
        bgDrop.selection = 0;

        var customBg = bgPanel.add("group");
        customBg.add("statictext", undefined, "R:");
        var bgR = customBg.add("edittext", undefined, "128");
        bgR.characters = 4;
        customBg.add("statictext", undefined, "G:");
        var bgG = customBg.add("edittext", undefined, "128");
        bgG.characters = 4;
        customBg.add("statictext", undefined, "B:");
        var bgB = customBg.add("edittext", undefined, "128");
        bgB.characters = 4;
        customBg.enabled = false;

        bgDrop.onChange = function () { customBg.enabled = (bgDrop.selection.index === 5); };

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Resize", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var newW, newH;
        if (absRadio.value) {
            newW = parseInt(wField.text, 10);
            newH = parseInt(hField.text, 10);
        } else {
            newW = currentW + parseInt(wField.text, 10);
            newH = currentH + parseInt(hField.text, 10);
        }

        if (isNaN(newW) || newW <= 0 || isNaN(newH) || newH <= 0) {
            alert("Please enter valid positive numbers for the width and height.");
            return;
        }

        var anchors = [
            AnchorPosition.TOPLEFT, AnchorPosition.TOPCENTER, AnchorPosition.TOPRIGHT,
            AnchorPosition.MIDDLELEFT, AnchorPosition.MIDDLECENTER, AnchorPosition.MIDDLERIGHT,
            AnchorPosition.BOTTOMLEFT, AnchorPosition.BOTTOMCENTER, AnchorPosition.BOTTOMRIGHT
        ];
        var anchor = anchors[anchorDrop.selection.index];

        // Set background color (canvas extension always fills with the BACKGROUND color)
        var bgIdx = bgDrop.selection.index;

        // Validate custom RGB fields before any state change
        var customR, customG, customB;
        if (bgIdx === 5) {
            customR = parseInt(bgR.text, 10);
            customG = parseInt(bgG.text, 10);
            customB = parseInt(bgB.text, 10);
            if (isNaN(customR) || customR < 0 || customR > 255 ||
                isNaN(customG) || customG < 0 || customG > 255 ||
                isNaN(customB) || customB < 0 || customB > 255) {
                alert("Enter RGB values 0-255.");
                return;
            }
        }

        var fillColor = null; // chosen extension color (null = transparent)
        if (bgIdx === 1) { fillColor = makeSolidColor(255, 255, 255); }
        else if (bgIdx === 2) { fillColor = makeSolidColor(0, 0, 0); }
        else if (bgIdx === 3) {
            // Foreground Color: copy foreground into background so the extension uses it
            fillColor = app.foregroundColor;
        }
        else if (bgIdx === 4) { fillColor = app.backgroundColor; }
        else if (bgIdx === 5) { fillColor = makeSolidColor(customR, customG, customB); }

        if (fillColor !== null && bgIdx !== 4) {
            app.backgroundColor = fillColor;
            bgChanged = true;
        }

        if (bgIdx === 0) {
            // resizeCanvas fills new area with the background color when a
            // Background layer exists; convert it to a normal layer so the
            // extension really is transparent.
            try { doc.backgroundLayer.isBackgroundLayer = false; } catch (eNoBg) {}
        }

        doc.resizeCanvas(UnitValue(newW, "px"), UnitValue(newH, "px"), anchor);

        if (fillColor !== null) {
            // resizeCanvas fills new area with the background color ONLY when
            // a Background layer exists; without one the extension is
            // transparent, so fill a new bottom layer with the chosen color.
            var hasBg = false;
            try { hasBg = doc.backgroundLayer != null; } catch (eNb) {}
            if (!hasBg) {
                var fillLayer = doc.artLayers.add();
                fillLayer.move(doc, ElementPlacement.PLACEATEND);
                doc.activeLayer = fillLayer;
                doc.selection.selectAll();
                doc.selection.fill(fillColor);
                doc.selection.deselect();
                fillLayer.name = "Canvas Fill";
            }
        }

        alert("Canvas resized to " + newW + " x " + newH + " px");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        if (bgChanged) app.backgroundColor = savedBgColor;
        app.preferences.rulerUnits = savedUnits;
    }

    function makeSolidColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = r; c.rgb.green = g; c.rgb.blue = b;
        return c;
    }
})();
