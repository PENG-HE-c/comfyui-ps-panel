/*
 * DodgeBurnSetup.jsx
 * Creates non-destructive dodge and burn layers for retouching.
 * Sets up 50% gray layers with Soft Light/Overlay blend modes.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    if (doc.mode !== DocumentMode.RGB) {
        alert("Dodge & Burn requires an RGB document (50% gray is only neutral in RGB).");
        return;
    }

    var dlg = new Window("dialog", "Dodge & Burn Setup");

    var modePanel = dlg.add("panel", undefined, "Blend Mode");
    var softLight = modePanel.add("radiobutton", undefined, "Soft Light (subtle, recommended)");
    var overlay = modePanel.add("radiobutton", undefined, "Overlay (stronger effect)");
    softLight.value = true;

    var layerPanel = dlg.add("panel", undefined, "Layer Setup");
    layerPanel.orientation = "column";
    layerPanel.alignChildren = ["left", "center"];
    var separateChk = layerPanel.add("checkbox", undefined, "Create separate Dodge and Burn layers");
    separateChk.value = true;
    var curveChk = layerPanel.add("checkbox", undefined, "Also create Curves dodge/burn layers");
    curveChk.value = false;
    var groupChk = layerPanel.add("checkbox", undefined, "Group all D&B layers together");
    groupChk.value = true;

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Create", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    try {

    var blendMode = softLight.value ? BlendMode.SOFTLIGHT : BlendMode.OVERLAY;
    var separate = separateChk.value;
    var addCurves = curveChk.value;
    var groupThem = groupChk.value;

    var grayColor = new SolidColor();
    grayColor.rgb.red = 128;
    grayColor.rgb.green = 128;
    grayColor.rgb.blue = 128;

    var dbGroup;
    if (groupThem) {
        dbGroup = doc.layerSets.add();
        dbGroup.name = "Dodge & Burn";
    }

    if (separate) {
        // Burn layer
        var burnLayer = dbGroup ? dbGroup.artLayers.add() : doc.artLayers.add();
        burnLayer.name = "Burn (darken)";
        doc.activeLayer = burnLayer;
        doc.selection.selectAll();
        doc.selection.fill(grayColor);
        doc.selection.deselect();
        burnLayer.blendMode = blendMode;

        // Dodge layer
        var dodgeLayer = dbGroup ? dbGroup.artLayers.add() : doc.artLayers.add();
        dodgeLayer.name = "Dodge (lighten)";
        doc.activeLayer = dodgeLayer;
        doc.selection.selectAll();
        doc.selection.fill(grayColor);
        doc.selection.deselect();
        dodgeLayer.blendMode = blendMode;
    } else {
        // Combined D&B layer
        var dbLayer = dbGroup ? dbGroup.artLayers.add() : doc.artLayers.add();
        dbLayer.name = "Dodge & Burn";
        doc.activeLayer = dbLayer;
        doc.selection.selectAll();
        doc.selection.fill(grayColor);
        doc.selection.deselect();
        dbLayer.blendMode = blendMode;
    }

    var maskFillFailed = false;
    if (addCurves) {
        // Create curves layers via Action Manager
        createCurvesLayer("Curves Dodge", true, dbGroup);
        createCurvesLayer("Curves Burn", false, dbGroup);
    }

    var summaryMsg = "Dodge & Burn layers created!\n\n" +
          "How to use:\n" +
          "- Paint WHITE to dodge (lighten)\n" +
          "- Paint BLACK to burn (darken)\n" +
          "- Use a soft brush at 5-15% opacity\n" +
          "- Paint on the gray layer(s)";
    if (maskFillFailed) {
        summaryMsg += "\n\nNote: the Curves masks could not be filled black automatically — fill both masks with black manually before painting.";
    }
    alert(summaryMsg);

    } catch (e) {
        alert("Error creating Dodge & Burn layers: " + e.message);
    }

    function createCurvesLayer(name, isDodge, parentGroup) {
        // Create a new curves adjustment via Action Manager
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putClass(app.stringIDToTypeID("contentLayer"));
        desc.putReference(app.charIDToTypeID("null"), ref);

        var contentDesc = new ActionDescriptor();
        var curvesDesc = new ActionDescriptor();

        var adjList = new ActionList();
        var adjDesc = new ActionDescriptor();

        var pointList = new ActionList();
        var p1 = new ActionDescriptor();
        p1.putDouble(app.stringIDToTypeID("horizontal"), 0);
        p1.putDouble(app.stringIDToTypeID("vertical"), 0);
        pointList.putObject(app.stringIDToTypeID("curvePoint"), p1);

        var p2 = new ActionDescriptor();
        if (isDodge) {
            p2.putDouble(app.stringIDToTypeID("horizontal"), 128);
            p2.putDouble(app.stringIDToTypeID("vertical"), 160);
        } else {
            p2.putDouble(app.stringIDToTypeID("horizontal"), 128);
            p2.putDouble(app.stringIDToTypeID("vertical"), 96);
        }
        pointList.putObject(app.stringIDToTypeID("curvePoint"), p2);

        var p3 = new ActionDescriptor();
        p3.putDouble(app.stringIDToTypeID("horizontal"), 255);
        p3.putDouble(app.stringIDToTypeID("vertical"), 255);
        pointList.putObject(app.stringIDToTypeID("curvePoint"), p3);

        adjDesc.putList(app.stringIDToTypeID("curve"), pointList);
        adjList.putObject(app.stringIDToTypeID("curvesAdjustment"), adjDesc);
        curvesDesc.putList(app.stringIDToTypeID("adjustment"), adjList);
        contentDesc.putObject(app.charIDToTypeID("Type"), app.stringIDToTypeID("curves"), curvesDesc);
        desc.putObject(app.charIDToTypeID("Usng"), app.stringIDToTypeID("contentLayer"), contentDesc);

        app.executeAction(app.charIDToTypeID("Mk  "), desc, DialogModes.NO);
        doc.activeLayer.name = name;

        // Hide the effect by filling the adjustment layer's mask with black (paint to
        // reveal). Make the layer MASK the active channel, invert it (white -> black),
        // then restore the composite (RGB) channel. (Previously this inverted the wrong
        // target and the mask was never hidden, so the curves applied globally.)
        try {
            var selMask = new ActionDescriptor();
            var maskRef = new ActionReference();
            maskRef.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("Msk "));
            selMask.putReference(app.charIDToTypeID("null"), maskRef);
            app.executeAction(app.charIDToTypeID("slct"), selMask, DialogModes.NO);

            app.executeAction(app.charIDToTypeID("Invr"), undefined, DialogModes.NO);

            var selRGB = new ActionDescriptor();
            var rgbRef = new ActionReference();
            rgbRef.putEnumerated(app.charIDToTypeID("Chnl"), app.charIDToTypeID("Chnl"), app.charIDToTypeID("RGB "));
            selRGB.putReference(app.charIDToTypeID("null"), rgbRef);
            app.executeAction(app.charIDToTypeID("slct"), selRGB, DialogModes.NO);
        } catch (e) {
            // Mask operations may vary by version — keep the layers (partial setup is
            // still useful) but flag it so the final alert tells the user to fill the
            // masks with black manually.
            maskFillFailed = true;
        }

        if (parentGroup) {
            doc.activeLayer.move(parentGroup, ElementPlacement.PLACEATEND);
        }
    }
})();
