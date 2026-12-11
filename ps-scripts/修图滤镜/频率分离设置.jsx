/*
 * FrequencySeparationSetup.jsx
 * Sets up frequency separation layers for skin retouching.
 * Creates low frequency (color/tone) and high frequency (texture) layers.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;
    var savedUnits = app.preferences.rulerUnits;

    try {
        app.preferences.rulerUnits = Units.PIXELS;

        if (doc.mode !== DocumentMode.RGB) {
            alert("Frequency Separation requires an RGB document.");
            return;
        }

        // 32-bit has no Apply Image path here (the 8-bit offset-128 math is wrong for it).
        if (doc.bitsPerChannel === BitsPerChannelType.THIRTYTWO) {
            alert("32-bit documents are not supported. Convert to 8- or 16-bit first.");
            return;
        }

        var dlg = new Window("dialog", "Frequency Separation Setup");

        var blurPanel = dlg.add("panel", undefined, "Settings");
        blurPanel.orientation = "column";
        blurPanel.alignChildren = ["left", "center"];

        var radiusGrp = blurPanel.add("group");
        radiusGrp.add("statictext", undefined, "Gaussian blur radius (px):");
        var radiusField = radiusGrp.add("edittext", undefined, "6");
        radiusField.characters = 6;
        blurPanel.add("statictext", undefined, "   (2-4 for close-ups, 6-10 for medium, 10-20 for wide)");

        var bitPanel = blurPanel.add("group");
        bitPanel.add("statictext", undefined, "Bit depth:");
        var bitInfo = bitPanel.add("statictext", undefined, doc.bitsPerChannel === BitsPerChannelType.EIGHT ? "8-bit" : "16-bit");

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        var blurRadius = parseFloat(radiusField.text);
        if (isNaN(blurRadius) || blurRadius < 0.1) { alert("Enter a valid blur radius (0.1-1000)."); return; }
        if (blurRadius > 1000) blurRadius = 1000;
        var is16bit = (doc.bitsPerChannel === BitsPerChannelType.SIXTEEN);

        // Flatten and prepare (this merges existing layers — confirm first)
        if (doc.layers.length > 1 && !confirm("This flattens the document (existing layers are merged). Continue?")) {
            return;
        }
        doc.flatten();
        var baseLayer = doc.activeLayer;
        baseLayer.name = "Original";

        // Create Low Frequency layer
        var lowLayer = baseLayer.duplicate();
        lowLayer.name = "Low Frequency (color/tone)";
        doc.activeLayer = lowLayer;
        lowLayer.applyGaussianBlur(blurRadius);

        // Create High Frequency layer
        var highLayer = baseLayer.duplicate();
        highLayer.name = "High Frequency (texture)";
        highLayer.move(lowLayer, ElementPlacement.PLACEBEFORE);
        doc.activeLayer = highLayer;

        // Apply Image to get the difference
        if (is16bit) {
            // 16-bit: Apply Image with Add calculation (inverted, scale 2)
            applyImageForFS(lowLayer.name);
        } else {
            // 8-bit: Apply Image with Subtract calculation (offset 128)
            applyImageForFS8bit(lowLayer.name);
        }

        highLayer.blendMode = BlendMode.LINEARLIGHT;

        // Create a group
        var fsGroup = doc.layerSets.add();
        fsGroup.name = "Frequency Separation";
        highLayer.move(fsGroup, ElementPlacement.PLACEATBEGINNING);
        lowLayer.move(fsGroup, ElementPlacement.PLACEATEND);

        // Hide original
        baseLayer.visible = false;

        alert("Frequency Separation setup complete!\n\n" +
              "Low Frequency: Use Clone Stamp or Healing Brush to fix colors/tone.\n" +
              "High Frequency: Use Clone Stamp (Current Layer) to fix texture.\n\n" +
              "Blur radius used: " + blurRadius + "px");

    } catch (e) {
        alert("Error: " + e.message + "\nLine: " + e.line);
    } finally {
        app.preferences.rulerUnits = savedUnits;
    }

    // NOTE: Apply Image applies to the ACTIVE layer (the High Frequency layer) using the
    // referenced SOURCE layer, whose composite channel must be the mode-specific
    // enum "RGB " — "Cmps" throws "General Photoshop error" here (verified on
    // Photoshop 27; with "RGB " the subtract/offset math produces the expected
    // 128-gray on identical layers). The script guards RGB mode up front.
    function applyImageForFS(layerName) {
        var desc = new ActionDescriptor();
        var calcDesc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("RGB "));
        ref.putName(app.charIDToTypeID("Lyr "), layerName); // source = Low Frequency layer
        calcDesc.putReference(app.charIDToTypeID("T   "), ref);
        calcDesc.putEnumerated(app.charIDToTypeID("Clcl"), app.charIDToTypeID("Clcl"), app.stringIDToTypeID("add"));
        calcDesc.putInteger(app.charIDToTypeID("Scl "), 2);
        calcDesc.putInteger(app.charIDToTypeID("Ofst"), 0);
        calcDesc.putBoolean(app.charIDToTypeID("Invr"), true);
        desc.putObject(app.charIDToTypeID("With"), app.charIDToTypeID("Clcl"), calcDesc);
        app.executeAction(app.charIDToTypeID("AppI"), desc, DialogModes.NO);
    }

    function applyImageForFS8bit(layerName) {
        var desc = new ActionDescriptor();
        var calcDesc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("RGB "));
        ref.putName(app.charIDToTypeID("Lyr "), layerName); // source = Low Frequency layer
        calcDesc.putReference(app.charIDToTypeID("T   "), ref);
        calcDesc.putEnumerated(app.charIDToTypeID("Clcl"), app.charIDToTypeID("Clcl"), app.stringIDToTypeID("subtract"));
        calcDesc.putInteger(app.charIDToTypeID("Scl "), 2);
        calcDesc.putInteger(app.charIDToTypeID("Ofst"), 128);
        desc.putObject(app.charIDToTypeID("With"), app.charIDToTypeID("Clcl"), calcDesc);
        app.executeAction(app.charIDToTypeID("AppI"), desc, DialogModes.NO);
    }
})();
