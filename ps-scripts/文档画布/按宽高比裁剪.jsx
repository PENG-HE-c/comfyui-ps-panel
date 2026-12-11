/*
 * CropToAspectRatio.jsx
 * Crops the current document to a specific aspect ratio.
 * Centers the crop area and supports common photo/video ratios.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Crop to Aspect Ratio");

        var ratioPanel = dlg.add("panel", undefined, "Aspect Ratio");
        ratioPanel.orientation = "column";
        ratioPanel.alignChildren = ["left", "center"];

        var presetDrop = ratioPanel.add("dropdownlist", undefined, [
            "1:1 (Square)",
            "4:3 (Standard)",
            "3:2 (35mm Photo)",
            "16:9 (Widescreen)",
            "16:10 (Widescreen Alt)",
            "21:9 (Ultrawide)",
            "2:3 (Portrait 35mm)",
            "3:4 (Portrait Standard)",
            "9:16 (Mobile Portrait)",
            "5:4 (Large Format)",
            "4:5 (Instagram Portrait)",
            "Custom"
        ]);
        presetDrop.selection = 0;

        var customGrp = ratioPanel.add("group");
        customGrp.add("statictext", undefined, "Width ratio:");
        var ratioW = customGrp.add("edittext", undefined, "1");
        ratioW.characters = 4;
        customGrp.add("statictext", undefined, "Height ratio:");
        var ratioH = customGrp.add("edittext", undefined, "1");
        ratioH.characters = 4;

        var anchorPanel = dlg.add("panel", undefined, "Anchor");
        var anchorDrop = anchorPanel.add("dropdownlist", undefined, [
            "Center", "Top Left", "Top Center", "Top Right",
            "Middle Left", "Middle Right",
            "Bottom Left", "Bottom Center", "Bottom Right"
        ]);
        anchorDrop.selection = 0;

        var infoText = dlg.add("statictext", undefined, "Current: " +
            Math.round(doc.width.as("px")) + " x " + Math.round(doc.height.as("px")) + " px");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Crop", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var ratios = [
            [1, 1], [4, 3], [3, 2], [16, 9], [16, 10], [21, 9],
            [2, 3], [3, 4], [9, 16], [5, 4], [4, 5]
        ];

        var rw, rh;
        if (presetDrop.selection.index < ratios.length) {
            rw = ratios[presetDrop.selection.index][0];
            rh = ratios[presetDrop.selection.index][1];
        } else {
            rw = parseInt(ratioW.text, 10);
            rh = parseInt(ratioH.text, 10);
        }

        if (isNaN(rw) || rw <= 0 || isNaN(rh) || rh <= 0) {
            alert("Please enter valid positive numbers for the width and height ratio.");
            return;
        }

        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        var targetRatio = rw / rh;
        var currentRatio = docW / docH;

        var cropW, cropH, cropX, cropY;

        if (currentRatio > targetRatio) {
            // Too wide - crop width
            cropH = docH;
            cropW = cropH * targetRatio;
        } else {
            // Too tall - crop height
            cropW = docW;
            cropH = cropW / targetRatio;
        }

        // Calculate position based on anchor
        var anchorIdx = anchorDrop.selection.index;
        switch (anchorIdx) {
            case 0: cropX = (docW - cropW) / 2; cropY = (docH - cropH) / 2; break; // Center
            case 1: cropX = 0; cropY = 0; break; // Top Left
            case 2: cropX = (docW - cropW) / 2; cropY = 0; break; // Top Center
            case 3: cropX = docW - cropW; cropY = 0; break; // Top Right
            case 4: cropX = 0; cropY = (docH - cropH) / 2; break; // Middle Left
            case 5: cropX = docW - cropW; cropY = (docH - cropH) / 2; break; // Middle Right
            case 6: cropX = 0; cropY = docH - cropH; break; // Bottom Left
            case 7: cropX = (docW - cropW) / 2; cropY = docH - cropH; break; // Bottom Center
            case 8: cropX = docW - cropW; cropY = docH - cropH; break; // Bottom Right
        }

        doc.crop([
            UnitValue(cropX, "px"),
            UnitValue(cropY, "px"),
            UnitValue(cropX + cropW, "px"),
            UnitValue(cropY + cropH, "px")
        ]);

        alert("Cropped to " + rw + ":" + rh + " (" +
              Math.round(cropW) + " x " + Math.round(cropH) + " px)");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
