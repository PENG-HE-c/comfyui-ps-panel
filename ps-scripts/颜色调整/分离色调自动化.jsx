/*
 * SplitToningAutomation.jsx
 * Applies split toning (different colors for highlights and shadows).
 * Popular in photography for adding mood and style to images.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        var dlg = new Window("dialog", "Split Toning");

        var presetPanel = dlg.add("panel", undefined, "Preset");
        var presetDrop = presetPanel.add("dropdownlist", undefined, [
            "Custom",
            "Classic Sepia",
            "Blue Shadows / Warm Highlights",
            "Teal Shadows / Orange Highlights",
            "Purple Shadows / Gold Highlights",
            "Green Shadows / Magenta Highlights",
            "Cool Blue / Cool Blue (monotone)"
        ]);
        presetDrop.selection = 1;

        var shadowPanel = dlg.add("panel", undefined, "Shadows Color (RGB)");
        shadowPanel.orientation = "row";
        shadowPanel.add("statictext", undefined, "R:");
        var sR = shadowPanel.add("edittext", undefined, "60");
        sR.characters = 4;
        shadowPanel.add("statictext", undefined, "G:");
        var sG = shadowPanel.add("edittext", undefined, "45");
        sG.characters = 4;
        shadowPanel.add("statictext", undefined, "B:");
        var sB = shadowPanel.add("edittext", undefined, "30");
        sB.characters = 4;

        var highPanel = dlg.add("panel", undefined, "Highlights Color (RGB)");
        highPanel.orientation = "row";
        highPanel.add("statictext", undefined, "R:");
        var hR = highPanel.add("edittext", undefined, "255");
        hR.characters = 4;
        highPanel.add("statictext", undefined, "G:");
        var hG = highPanel.add("edittext", undefined, "230");
        hG.characters = 4;
        highPanel.add("statictext", undefined, "B:");
        var hB = highPanel.add("edittext", undefined, "180");
        hB.characters = 4;

        var strengthPanel = dlg.add("panel", undefined, "Strength");
        strengthPanel.orientation = "row";
        strengthPanel.add("statictext", undefined, "Shadow strength (%):");
        var ssField = strengthPanel.add("edittext", undefined, "30");
        ssField.characters = 4;
        strengthPanel.add("statictext", undefined, "Highlight strength (%):");
        var hsField = strengthPanel.add("edittext", undefined, "20");
        hsField.characters = 4;

        var convertBW = dlg.add("checkbox", undefined, "Convert to B&W first");
        convertBW.value = false;

        presetDrop.onChange = function () {
            var presets = [
                null, // Custom
                { sr: 60, sg: 45, sb: 30, hr: 255, hg: 230, hb: 180 },
                { sr: 30, sg: 50, sb: 80, hr: 255, hg: 220, hb: 170 },
                { sr: 0, sg: 100, sb: 110, hr: 255, hg: 140, hb: 50 },
                { sr: 80, sg: 40, sb: 100, hr: 255, hg: 200, hb: 60 },
                { sr: 40, sg: 80, sb: 40, hr: 200, hg: 80, hb: 150 },
                { sr: 40, sg: 60, sb: 100, hr: 100, hg: 140, hb: 200 }
            ];
            var idx = presetDrop.selection.index;
            if (idx > 0 && presets[idx]) {
                sR.text = String(presets[idx].sr); sG.text = String(presets[idx].sg); sB.text = String(presets[idx].sb);
                hR.text = String(presets[idx].hr); hG.text = String(presets[idx].hg); hB.text = String(presets[idx].hb);
            }
        };

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Apply", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        // Validate inputs BEFORE modifying the document (so we don't flatten then fail).
        var sr0 = parseInt(sR.text, 10), sg0 = parseInt(sG.text, 10), sb0 = parseInt(sB.text, 10);
        var hr0 = parseInt(hR.text, 10), hg0 = parseInt(hG.text, 10), hb0 = parseInt(hB.text, 10);
        if (isNaN(sr0) || isNaN(sg0) || isNaN(sb0) || isNaN(hr0) || isNaN(hg0) || isNaN(hb0) ||
            sr0 < 0 || sr0 > 255 || sg0 < 0 || sg0 > 255 || sb0 < 0 || sb0 > 255 ||
            hr0 < 0 || hr0 > 255 || hg0 < 0 || hg0 > 255 || hb0 < 0 || hb0 > 255) {
            alert("Enter valid RGB values (0-255) for both colors.");
            return;
        }

        // Bitmap can't convert directly to RGB; route through Grayscale first.
        if (doc.mode === DocumentMode.BITMAP) doc.changeMode(ChangeMode.GRAYSCALE);
        if (doc.mode !== DocumentMode.RGB) doc.changeMode(ChangeMode.RGB);

        doc.flatten();

        if (convertBW.value) {
            doc.activeLayer.desaturate();
        }

        var shadowStr = parseInt(ssField.text, 10);
        var highlightStr = parseInt(hsField.text, 10);
        if (isNaN(shadowStr) || shadowStr < 0) shadowStr = 30;
        if (shadowStr > 100) shadowStr = 100;
        if (isNaN(highlightStr) || highlightStr < 0) highlightStr = 20;
        if (highlightStr > 100) highlightStr = 100;

        // Design limitation: both tint layers cover the image edge-to-edge and
        // rely on Multiply/Screen blend modes to bias shadows vs highlights.
        // True split toning would add luminosity masks (shadows vs highlights)
        // to each fill layer so each tint affects only its own tonal range.

        // Create shadow toning layer
        var shadowLayer = doc.artLayers.add();
        shadowLayer.name = "Shadow Tone";
        doc.activeLayer = shadowLayer;
        doc.selection.selectAll();
        var shadowColor = new SolidColor();
        shadowColor.rgb.red = sr0;
        shadowColor.rgb.green = sg0;
        shadowColor.rgb.blue = sb0;
        doc.selection.fill(shadowColor);
        doc.selection.deselect();
        shadowLayer.blendMode = BlendMode.MULTIPLY;
        shadowLayer.opacity = shadowStr;

        // Create highlight toning layer
        var highlightLayer = doc.artLayers.add();
        highlightLayer.name = "Highlight Tone";
        doc.activeLayer = highlightLayer;
        doc.selection.selectAll();
        var highlightColor = new SolidColor();
        highlightColor.rgb.red = hr0;
        highlightColor.rgb.green = hg0;
        highlightColor.rgb.blue = hb0;
        doc.selection.fill(highlightColor);
        doc.selection.deselect();
        highlightLayer.blendMode = BlendMode.SCREEN;
        highlightLayer.opacity = highlightStr;

        alert("Split toning applied.\nAdjust layer opacities to fine-tune the effect.");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }
})();
